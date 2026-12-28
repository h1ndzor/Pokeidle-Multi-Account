//! Porta de `src/lives-runner.js`: abre, vigia, premia e fecha as lives escolhidas por comando.
//!
//! Janela aberta = ficha numerada; espera por promessa = pedido numerado. Quem hospeda devolve as
//! respostas por [`LivesRunner::leitura_chegou`], [`LivesRunner::recompensa_chegou`] e
//! [`LivesRunner::saida_concluida`], e os fechamentos por [`LivesRunner::janela_fechou`].
use crate::lives_memory::{AmbienteMemoria, Lancou, LivesMemory};
use crate::lives_recompensas::{due, failure, finish, missing_warning, Acao, Recompensas, Trava, ACOES};
use monitor::js::numero_json_opt;
use regras::lives_policy::{channel, key, normalize_config, select, Capacity};
use serde_json::{json, Value};

pub const INTERVALO_MS: u32 = 5000;

pub type Ficha = u64;
pub type Janela = u64;

/// Argumentos do `onClosed` da janela.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Fechamento {
    pub failed: bool,
    pub ready: bool,
    pub stalled: bool,
}

pub struct Abertura {
    /// Avisos de fechamento que chegaram antes de `openWindow` devolver ou lançar.
    pub fechamentos: Vec<Fechamento>,
    pub janela: Result<Janela, Lancou>,
}

pub trait Ambiente: AmbienteMemoria {
    fn agora(&mut self) -> f64;
    /// `official()`: linhas de `regras::lives_policy::official_rows`.
    fn oficiais(&mut self) -> Vec<Value>;
    /// `opcoes` é a configuração atual; `None` na janela de entrada.
    fn abrir(&mut self, ficha: Ficha, alvo: &Value, quality160: bool, opcoes: Option<&Value>) -> Abertura;
    fn destruir(&mut self, janela: Janela);
    fn opcoes(&mut self, janela: Janela, config: &Value);
    fn pronta(&mut self, janela: Janela) -> bool;
    fn ler(&mut self, janela: Janela, pedido: u64) -> Result<(), Lancou>;
    fn recompensa(&mut self, janela: Janela, acao: Acao, follow: bool, pedido: u64) -> Result<(), Lancou>;
    /// `setInterval` único de [`INTERVALO_MS`]; cada disparo chama [`LivesRunner::tick`].
    fn ligar_relogio(&mut self);
    fn desligar_relogio(&mut self);
    /// `rewardError`.
    fn registrar(&mut self, mensagem: &str);
    /// `changed()`.
    fn mudou(&mut self, runner: &LivesRunner);
    /// Quais lives abrir agora. O padrão é o `select` do app atual (audiência); o app em Rust
    /// sobrescreve para pôr os canais seguidos na frente. Recebe a configuração já normalizada.
    fn escolher(&mut self, config: &Value, linhas: &[Value], ativos: &[Value]) -> Vec<Value> {
        select(config, &Value::Array(linhas.to_vec()), &Value::Array(ativos.to_vec()))
    }
    fn confirmar_saida(&mut self) -> bool;
    /// `clear()`: o fim chega por [`LivesRunner::saida_concluida`].
    fn limpar(&mut self) -> Result<(), Lancou>;
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Saida {
    #[default]
    Idle,
    Clearing,
    Done,
    Failed,
}

impl Saida {
    pub fn nome(self) -> &'static str {
        match self {
            Saida::Idle => "idle",
            Saida::Clearing => "clearing",
            Saida::Done => "done",
            Saida::Failed => "failed",
        }
    }
}

#[derive(Debug)]
struct Entrada {
    id: String,
    ficha: Ficha,
    live: Value,
    janela: Option<Janela>,
    recompensas: Recompensas,
    /// `busy`: pedido de leitura em curso.
    leitura: Option<u64>,
    status: &'static str,
    repetida: bool,
    ja_abriu: bool,
}

#[derive(Debug)]
struct Limite {
    chave: String,
    acao: Acao,
    trava: Trava,
    pedido: Option<u64>,
    dono: Option<Ficha>,
}

impl Limite {
    fn cancelar(&mut self, agora: f64) {
        // Mesmo cancelado, um script já enviado pode ter clicado.
        if self.trava.follow {
            self.trava.next = self.trava.next.max(agora + self.acao.intervalo());
        }
        self.dono = None;
        self.trava.follow = false;
        self.pedido = None;
    }
}

#[derive(Debug)]
struct Entrar {
    ficha: Ficha,
    janela: Option<Janela>,
}

#[derive(Debug)]
pub struct LivesRunner {
    saida: Saida,
    ativas: Vec<Entrada>,
    limites: Vec<Limite>,
    guarda: LivesMemory,
    config: Value,
    erro: String,
    entrar: Option<Entrar>,
    relogio: bool,
    fichas: Ficha,
    pedidos: u64,
}

impl Default for LivesRunner {
    fn default() -> Self {
        LivesRunner {
            saida: Saida::Idle,
            ativas: Vec::new(),
            limites: Vec::new(),
            guarda: LivesMemory::default(),
            config: normalize_config(&Value::Null),
            erro: String::new(),
            entrar: None,
            relogio: false,
            fichas: 0,
            pedidos: 0,
        }
    }
}

/// Por canal, inclusive após recarregar. O Daily é da sessão Kick, não do canal.
fn chave_limite(id: &str, acao: Acao) -> String {
    if acao == Acao::DailyKick { acao.nome().into() } else { format!("{}:{id}", acao.nome()) }
}

fn plataforma(live: &Value) -> &str {
    live["platform"].as_str().unwrap_or("")
}

/// Mensagem do `TypeError` ao ler `value.x` ou `Object.hasOwn(value)` sem valor.
const SEM_VALOR: &str = "valor ausente";

impl LivesRunner {
    pub fn novo() -> Self {
        Self::default()
    }

    fn ligada(&self, acao: Acao) -> bool {
        self.config[acao.nome()] == true
    }

    fn lives(&self) -> Vec<Value> {
        let mut primeira_kick = true;
        self.ativas
            .iter()
            .map(|e| {
                let diaria = primeira_kick && plataforma(&e.live) == "kick";
                primeira_kick &= !diaria;
                let mut sem_seletor = false;
                let mut erros: Vec<String> = Vec::new();
                for acao in ACOES {
                    if !self.ligada(acao) || (acao == Acao::DailyKick && !diaria) {
                        continue;
                    }
                    let chave = chave_limite(&e.id, acao);
                    let trava = self.limites.iter().find(|l| l.chave == chave).map(|l| l.trava).unwrap_or_default();
                    let aviso = missing_warning(acao, trava.misses);
                    sem_seletor |= !aviso.is_empty();
                    let texto = if aviso.is_empty() { failure(acao, trava.failures) } else { aviso };
                    if !texto.is_empty() {
                        erros.push(texto);
                    }
                }
                let mut linha = e.live.clone();
                linha["status"] = json!(e.status);
                linha["pontos"] = numero_json_opt(e.recompensas.pontos);
                linha["bauPronto"] = json!(e.recompensas.bau_pronto);
                linha["ultimoResgate"] = json!(e.recompensas.ultimo_resgate);
                linha["erro"] = json!(erros.join(" "));
                linha["seletorNaoEncontrado"] = json!(sem_seletor);
                linha
            })
            .collect()
    }

    pub fn state(&self) -> Value {
        let mut s = self.config.clone();
        s["logoutStatus"] = json!(self.saida.nome());
        s["error"] = json!(self.erro);
        s["memoryWarning"] = json!(self.guarda.warning());
        s["lives"] = Value::Array(self.lives());
        s
    }

    fn fechar(&mut self, ficha: Ficha, amb: &mut dyn Ambiente) {
        let Some(i) = self.ativas.iter().position(|e| e.ficha == ficha) else { return };
        let entrada = self.ativas.remove(i);
        for limite in self.limites.iter_mut().filter(|l| l.dono == Some(ficha)) {
            limite.cancelar(amb.agora());
        }
        if self.ativas.is_empty() && self.relogio {
            self.guarda.reset();
            amb.desligar_relogio();
            self.relogio = false;
        }
        if let Some(j) = entrada.janela {
            amb.destruir(j);
        }
    }

    fn fechar_entrada(&mut self, amb: &mut dyn Ambiente) {
        if let Some(j) = self.entrar.take().and_then(|e| e.janela) {
            amb.destruir(j);
        }
    }

    fn desligar_acoes(&mut self, proxima: &Value, amb: &mut dyn Ambiente) {
        let ligada = |a: Acao| proxima[a.nome()] == true;
        for limite in self.limites.iter_mut().filter(|l| !ligada(l.acao)) {
            limite.cancelar(amb.agora());
            limite.trava.failures = 0;
            limite.trava.misses = 0;
        }
        for e in &mut self.ativas {
            if !ligada(Acao::MostrarPontos) {
                e.recompensas.pontos = None;
            }
            if !ligada(Acao::AutoBau) {
                e.recompensas.bau_pronto = false;
                if !ligada(Acao::DailyKick) {
                    e.recompensas.ultimo_resgate = None;
                }
            }
        }
    }

    pub fn stop(&mut self, amb: &mut dyn Ambiente) {
        self.config = normalize_config(&Value::Null);
        let config = self.config.clone();
        self.desligar_acoes(&config, amb);
        self.erro.clear();
        self.fechar_entrada(amb);
        while let Some(ficha) = self.ativas.first().map(|e| e.ficha) {
            self.fechar(ficha, amb);
        }
    }

    /// Fecha as que saíram das oficiais; `true` se alguma saiu.
    fn podar(&mut self, linhas: &[Value], amb: &mut dyn Ambiente) -> bool {
        let validas: Vec<String> = linhas.iter().map(key).collect();
        let fora: Vec<Ficha> = self.ativas.iter().filter(|e| !validas.contains(&e.id)).map(|e| e.ficha).collect();
        for ficha in &fora {
            self.fechar(*ficha, amb);
        }
        !fora.is_empty()
    }

    fn sondar(&mut self, ficha: Ficha, janela: Janela, amb: &mut dyn Ambiente) {
        let Some(e) = self.ativas.iter_mut().find(|e| e.ficha == ficha && e.leitura.is_none()) else { return };
        self.pedidos += 1;
        let pedido = self.pedidos;
        e.leitura = Some(pedido);
        if amb.ler(janela, pedido).is_err() {
            self.leitura_chegou(pedido, None, amb);
        }
    }

    /// Resposta de `window.read()`; `None` se falhou.
    pub fn leitura_chegou(&mut self, pedido: u64, resposta: Option<&Value>, amb: &mut dyn Ambiente) {
        let Some(e) = self.ativas.iter_mut().find(|e| e.leitura == Some(pedido)) else { return };
        e.leitura = None;
        let status = match resposta.and_then(Value::as_str) {
            Some("tocando") => "tocando",
            Some("pausado") => "pausado",
            Some("mudo-no-player") => "mudo-no-player",
            _ => "desconhecido",
        };
        if e.status != status {
            e.status = status;
            amb.mudou(self);
        }
    }

    fn premiar(&mut self, ficha: Ficha, id: &str, janela: Janela, acao: Acao, amb: &mut dyn Ambiente) {
        if !self.ligada(acao) {
            return;
        }
        let chave = chave_limite(id, acao);
        let i = self.limites.iter().position(|l| l.chave == chave).unwrap_or_else(|| {
            self.limites.push(Limite { chave, acao, trava: Trava::default(), pedido: None, dono: None });
            self.limites.len() - 1
        });
        let limite = &mut self.limites[i];
        if limite.pedido.is_some() || !due(acao, &self.config, &limite.trava, amb.agora()) {
            return;
        }
        self.pedidos += 1;
        let pedido = self.pedidos;
        limite.pedido = Some(pedido);
        limite.dono = Some(ficha);
        limite.trava.next = amb.agora() + acao.intervalo();
        if amb.recompensa(janela, acao, limite.trava.follow, pedido).is_err() {
            self.recompensa_chegou(pedido, None, amb);
        }
    }

    /// Resposta de `window.reward()`; `None` para `undefined` ou falha. Um pedido cancelado é ignorado.
    pub fn recompensa_chegou(&mut self, pedido: u64, resposta: Option<&Value>, amb: &mut dyn Ambiente) {
        let Some(limite) = self.limites.iter_mut().find(|l| l.pedido == Some(pedido)) else { return };
        let (acao, dono, antes) = (limite.acao, limite.dono, limite.trava);
        limite.pedido = None;
        let (trava, remendo) = finish(acao, &antes, resposta, amb.agora());
        limite.trava = trava;
        if !trava.follow {
            limite.dono = None;
        }
        let ligada = self.ligada(acao);
        let Some(e) = self.ativas.iter_mut().find(|e| Some(e.ficha) == dono) else { return };
        if !ligada {
            return;
        }
        if trava.failures == 3 {
            amb.registrar(&failure(acao, trava.failures));
        }
        let (aviso, aviso_antes) = (missing_warning(acao, trava.misses), missing_warning(acao, antes.misses));
        if !aviso.is_empty() && aviso_antes.is_empty() {
            amb.registrar(&aviso);
        }
        let mudou = remendo.aplicar(&mut e.recompensas);
        if mudou || aviso != aviso_antes || antes.failures != trava.failures {
            amb.mudou(self);
        }
    }

    pub fn tick(&mut self, amb: &mut dyn Ambiente) {
        let linhas = amb.oficiais();
        let saiu = self.podar(&linhas, amb);
        let ativas: Vec<(String, Option<Janela>)> = self.ativas.iter().map(|e| (e.id.clone(), e.janela)).collect();
        let agora = amb.agora();
        if self.guarda.tick(agora, &ativas, amb) || saiu {
            amb.mudou(self);
        }
        let mut diaria = true;
        let fichas: Vec<Ficha> = self.ativas.iter().map(|e| e.ficha).collect();
        for ficha in fichas {
            let Some(e) = self.ativas.iter().find(|e| e.ficha == ficha) else { continue };
            let (id, kick, janela) = (e.id.clone(), plataforma(&e.live) == "kick", e.janela);
            let primeira_kick = diaria && kick;
            diaria &= !primeira_kick;
            let Some(janela) = janela.filter(|j| amb.pronta(*j)) else { continue };
            self.sondar(ficha, janela, amb);
            self.premiar(ficha, &id, janela, Acao::MostrarPontos, amb);
            self.premiar(ficha, &id, janela, Acao::AutoBau, amb);
            if primeira_kick {
                self.premiar(ficha, &id, janela, Acao::DailyKick, amb);
            }
        }
    }

    /// Chave (`plataforma:canal`) da janela aberta, para o app ligar a leitura do botão Seguir.
    pub fn chave_da_janela(&self, janela: Janela) -> Option<String> {
        self.ativas.iter().find(|e| e.janela == Some(janela) || e.ficha == janela).map(|e| e.id.clone())
    }

    /// Fecha uma live aberta pela chave. `false` quando ela já não estava aberta.
    pub fn fechar_chave(&mut self, id: &str, amb: &mut dyn Ambiente) -> bool {
        let Some(ficha) = self.ativas.iter().find(|e| e.id == id).map(|e| e.ficha) else { return false };
        self.fechar(ficha, amb);
        true
    }

    /// Abre uma live já escolhida (troca de canal), sem escolher de novo.
    pub fn iniciar_live(&mut self, live: &Value, amb: &mut dyn Ambiente) {
        self.iniciar(live.clone(), false, false, amb);
    }

    /// Limpa o erro na tela depois de uma troca que deu certo.
    pub fn limpar_erro(&mut self) {
        self.erro.clear();
    }

    fn nova_ficha(&mut self) -> Ficha {
        self.fichas += 1;
        self.fichas
    }

    fn iniciar(&mut self, live: Value, repetida: bool, ja_abriu: bool, amb: &mut dyn Ambiente) {
        let (id, ficha) = (key(&live), self.nova_ficha());
        self.ativas.push(Entrada {
            id: id.clone(),
            ficha,
            live: live.clone(),
            janela: None,
            recompensas: Recompensas::default(),
            leitura: None,
            status: "desconhecido",
            repetida,
            ja_abriu,
        });
        let abertura = amb.abrir(ficha, &live, self.config["quality160"] == true, Some(&self.config));
        for f in abertura.fechamentos {
            self.janela_fechou(ficha, f, amb);
        }
        match abertura.janela {
            Ok(janela) => {
                if let Some(e) = self.ativas.iter_mut().find(|e| e.ficha == ficha) {
                    e.janela = Some(janela);
                }
                if !self.relogio && self.ativas.iter().any(|e| e.id == id) {
                    self.relogio = true;
                    amb.ligar_relogio();
                    if self.config["memoryGuard"] == true {
                        self.guarda.start(amb.agora());
                    }
                }
            }
            Err(Lancou) => self.janela_fechou(ficha, Fechamento { failed: true, ..Default::default() }, amb),
        }
    }

    /// `onClosed` de qualquer janela aberta por [`Ambiente::abrir`]. Ficha já encerrada é ignorada.
    pub fn janela_fechou(&mut self, ficha: Ficha, f: Fechamento, amb: &mut dyn Ambiente) {
        if self.entrar.as_ref().is_some_and(|e| e.ficha == ficha) {
            self.entrar = None;
            if f.failed {
                self.erro = "Não foi possível abrir a janela de entrada.".into();
                amb.mudou(self);
            }
            return;
        }
        let Some(e) = self.ativas.iter().find(|e| e.ficha == ficha) else { return };
        let (id, live, repetida, abriu) = (e.id.clone(), e.live.clone(), e.repetida, e.ja_abriu || f.ready);
        self.fechar(ficha, amb);
        if f.failed || f.ready {
            let mensagem = if abriu { "A live fechou ou travou depois de abrir." } else { "Não foi possível abrir a live." };
            let autorizada = self.config["enabled"] == true && self.config["acceptedRisk"] == true;
            if f.stalled && !repetida && autorizada && amb.oficiais().iter().any(|l| key(l) == id) {
                amb.registrar(&format!("{mensagem} Sem resposta. Tentando de novo."));
                self.iniciar(live, true, abriu, amb);
            } else {
                self.erro = format!("{mensagem}{}", if f.stalled { " Sem resposta. Tente abrir de novo." } else { "" });
                amb.registrar(&self.erro);
            }
        }
        amb.mudou(self);
    }

    fn abrir_entrada(&mut self, plataforma: Option<&Value>, amb: &mut dyn Ambiente) {
        self.fechar_entrada(amb);
        let ficha = self.nova_ficha();
        self.entrar = Some(Entrar { ficha, janela: None });
        let mut alvo = json!({});
        if let Some(p) = plataforma {
            alvo["platform"] = p.clone();
        }
        let abertura = amb.abrir(ficha, &alvo, false, None);
        for f in abertura.fechamentos {
            self.janela_fechou(ficha, f, amb);
        }
        match abertura.janela {
            Ok(j) => {
                if let Some(e) = self.entrar.as_mut().filter(|e| e.ficha == ficha) {
                    e.janela = Some(j);
                }
            }
            Err(Lancou) => self.janela_fechou(ficha, Fechamento { failed: true, ..Default::default() }, amb),
        }
    }

    pub fn logout(&mut self, amb: &mut dyn Ambiente) {
        if self.saida == Saida::Clearing || !amb.confirmar_saida() {
            return;
        }
        self.saida = Saida::Clearing;
        self.stop(amb);
        amb.mudou(self);
        if amb.limpar().is_err() {
            self.saida_concluida(false, amb);
        }
    }

    pub fn saida_concluida(&mut self, limpou: bool, amb: &mut dyn Ambiente) {
        if self.saida != Saida::Clearing {
            return;
        }
        self.saida = if limpou { Saida::Done } else { Saida::Failed };
        if !limpou {
            self.erro = "Não foi possível limpar todos os dados das Lives. Tente sair novamente.".into();
        }
        amb.mudou(self);
    }

    /// O formato já foi conferido por `regras::lives_policy::valid_command`. `Err` é o `TypeError`
    /// do original quando falta o valor (depois dos mesmos efeitos).
    pub fn command(&mut self, nome: &str, valor: Option<&Value>, amb: &mut dyn Ambiente) -> Result<(), &'static str> {
        if self.saida == Saida::Clearing {
            return Ok(());
        }
        self.saida = Saida::Idle;
        self.erro.clear();
        let valor_ou_nulo = valor.unwrap_or(&Value::Null);
        if nome == "lives-app-config" {
            let mut proxima = normalize_config(valor_ou_nulo);
            if proxima["enabled"] != true || proxima["quality160"] != self.config["quality160"] {
                self.stop(amb);
            }
            if valor_ou_nulo.is_null() {
                return Err(SEM_VALOR);
            }
            // Somente o formato legado conserva max para a tela anterior.
            if let Some(max) = regras::jsval::field(valor_ou_nulo, "max") {
                proxima["max"] = max.clone();
            }
            self.desligar_acoes(&proxima, amb);
            self.config = proxima;
            let mut vagas = Capacity::nova(&self.config);
            let ativas: Vec<_> = self.ativas.iter().map(|e| (e.ficha, e.janela, vagas.reserve(plataforma(&e.live)))).collect();
            for (ficha, janela, cabe) in ativas {
                match janela {
                    _ if !cabe => self.fechar(ficha, amb),
                    Some(j) => amb.opcoes(j, &self.config),
                    None => {}
                }
            }
            if self.config["memoryGuard"] != true {
                self.guarda.reset();
            } else if !self.ativas.is_empty() {
                self.guarda.start(amb.agora());
            }
        } else if self.config["enabled"] != true {
            self.erro = "Aceite o risco e ligue Lives no app.".into();
        } else if nome == "lives-app-login" {
            self.abrir_entrada(valor, amb);
        } else if nome == "lives-app-open" {
            let linhas = amb.oficiais();
            self.podar(&linhas, amb);
            let vazia = linhas.is_empty();
            let escolhas = amb.escolher(&self.config, &linhas, &self.lives());
            if escolhas.is_empty() && self.ativas.is_empty() {
                self.erro = if vazia { "Nenhuma live oficial ativa no momento." } else { "Aumente o limite de uma plataforma com live ativa." }.into();
            }
            for live in escolhas {
                self.iniciar(live, false, false, amb);
            }
        } else if nome == "lives-app-close" || nome == "lives-app-reload" {
            if valor_ou_nulo.is_null() {
                return Err(SEM_VALOR);
            }
            let campo = |k: &str| valor_ou_nulo.get(k).unwrap_or(&Value::Null);
            let plataforma = campo("platform").as_str().unwrap_or("");
            let id = key(&json!({ "platform": plataforma, "channel": channel(plataforma, campo("channel")) }));
            let Some(e) = self.ativas.iter().find(|e| e.id == id) else { return Ok(()) };
            let (ficha, live) = (e.ficha, e.live.clone());
            self.fechar(ficha, amb);
            if nome == "lives-app-reload" {
                if amb.oficiais().iter().any(|l| key(l) == id) {
                    self.iniciar(live, false, false, amb);
                } else {
                    self.erro = "A live não está mais ativa.".into();
                }
            }
        }
        Ok(())
    }
}
