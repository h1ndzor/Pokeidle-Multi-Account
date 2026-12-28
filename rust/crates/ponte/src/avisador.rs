//! Avisos da etapa 3: o que vai para a Atividade, o que vira notificação do Windows e o que fica em silêncio. É a parte
//! de avisar de `createMonitor` (`src/monitor.js`) e de `src/main.js`; as regras vêm de `regras` e `util`.
//! Aqui nada clica, gasta ou troca de caça. A única ação é recarregar a página que FALHOU, e só com a opção da pessoa.
use crate::bloqueio::BLOQUEADO;
use crate::guardados::Prefs;
use crate::js::{conta, inteiro, sim};
use crate::leitura::{self, de_dados, para_dados, Acontecimento, Leitura, Lida, RESUMO_DO_ESTOQUE};
use crate::nucleo::{Efeito, Nucleo, CONTAS};
use dados::estoque_monitor::Resumo;
use dados::estoque_resumo::{Persistencia, ResumoEstoque};
use dados::js::Js;
use dados::period_summary::{Despachante, Rodada};
use monitor::monitor::next_daily;
use regras::account_health::{Ctx, Saude, TimerAcao};
use regras::alert_rules::Alertas;
use regras::command_guard;
use regras::objective_alerts::AlertasObjetivos;
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};
use util::game_clock::{day_key, hour_of, next_torre_reset, torre_day_key};
use util::quiet_hours;

/// Eventos de uma conta em sequência viram uma notificação só.
const LOTE_MS: f64 = 4_000.0;
const LINHAS_DO_LOTE: usize = 4;
const VOTO_MS: f64 = 24.0 * 3_600_000.0;
const VEZ_MS: f64 = 20_000.0;
const REDE_MS: f64 = 15_000.0;
const DIA_MS: f64 = 86_400_000.0;
const FALHA_REPETIDA_MS: f64 = 3_600_000.0;
const HORA_MS: i64 = 3_600_000;
const DIA_I64_MS: i64 = 24 * HORA_MS;
const TORRE_RESET_HORA: i64 = 18;
const TORRE_LEMBRETE_PADRAO: i64 = 16;
const PASSE_LEMBRETE_HORA: f64 = 21.0;
/// Nas preferências: o dia já lembrado, por tipo (`torre`, `passe`) e por conta. Só a data (`AAAA-MM-DD`), sem nome nem
/// dado do jogo. Reabrir o app no mesmo dia não repete o lembrete; se o disco falhar, vale o que está na memória.
const AVISADOS: &str = "lembretesAvisados";
/// Avisos guardados na lista de Atividade.
const RECENTES: usize = 150;
const APP: &str = "PokeIdle Multi";
/// O que uma notificação diz com o app travado pela senha.
const SEM_DETALHES: &str = "Há uma atualização de atividade no aplicativo.";
pub(crate) const SEM_REDE: &str = "Rede indisponível no Windows";
const OPCOES_INVALIDAS: &str = "Opções inválidas";
/// Os tipos que a tela pode ligar e desligar (`NOTIFY_KEYS` de `src/main.js`).
const TIPOS: [&str; 12] = ["quedas", "lenta", "shiny", "p5", "drop", "sniper", "reminders", "lives", "liveEnded", "estoque", "kick", "objetivos"];
/// Tipos de partes do app que ainda não existem em Rust: a tela os mostra desligados, e o valor do arquivo fica.
pub(crate) const TIPOS_QUE_FALTAM: [&str; 3] = ["sniper", "kick", "torre-dia"];

/// Botão de uma notificação. O argumento viaja no XML e volta pelo evento de ativação do Windows.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AcaoNotificacao {
    /// Abrir a candidata da proposta `proposta` da plataforma. Só vale enquanto ela for a vigente.
    TrocarLive { plataforma: String, proposta: u64 },
}

impl AcaoNotificacao {
    pub fn rotulo(&self) -> &'static str {
        "Trocar"
    }
    pub fn argumento(&self) -> String {
        match self {
            AcaoNotificacao::TrocarLive { plataforma, proposta } => format!("lives-trocar:{plataforma}:{proposta}"),
        }
    }
    /// Só aceita os argumentos que este programa gera; qualquer outro texto é ignorado.
    pub fn de_argumento(texto: &str) -> Option<AcaoNotificacao> {
        let (p, n) = texto.strip_prefix("lives-trocar:")?.split_once(':')?;
        if !matches!(p, "twitch" | "kick") || n.is_empty() || n.len() > 15 || !n.bytes().all(|b| b.is_ascii_digit()) || n.starts_with('0') {
            return None;
        }
        Some(AcaoNotificacao::TrocarLive { plataforma: p.into(), proposta: n.parse().ok()? })
    }
}

/// Uma notificação do Windows. O clique mostra a janela e, se houver, a conta.
#[derive(Debug, Clone, PartialEq)]
pub struct Notificacao {
    pub titulo: String,
    pub texto: String,
    pub conta: Option<usize>,
    /// Pedido da tela que espera saber se ela saiu (só o teste).
    pub espera: Option<u64>,
    /// O bloqueio em que ela nasceu (`crate::trava`): depois do seguinte, não é mais entregue. None: não diz nada das
    /// contas, e sai também com o app travado.
    pub geracao: Option<u64>,
    /// Botão opcional; o clique nele chega por [`crate::trava::Retorno::Acao`].
    pub acao: Option<AcaoNotificacao>,
}

impl Notificacao {
    /// O texto no formato que o Windows pede. Nomes vêm do jogo e da pessoa: nada neles pode virar marcação.
    pub fn xml(&self) -> String {
        let limpo = |t: &str, max: usize| {
            let mut s = String::new();
            for c in t.chars().filter(|c| *c == '\n' || !(c.is_control() || matches!(c, '\u{fffe}' | '\u{ffff}'))).take(max) {
                match c {
                    '&' => s += "&amp;",
                    '<' => s += "&lt;",
                    '>' => s += "&gt;",
                    c => s.push(c),
                }
            }
            s
        };
        let (titulo, texto) = (limpo(&self.titulo, 120), limpo(&self.texto, 800));
        let acoes = match &self.acao {
            Some(a) => format!("<actions><action content=\"{}\" arguments=\"{}\"/></actions>", limpo(a.rotulo(), 20), limpo(&a.argumento(), 60)),
            None => String::new(),
        };
        format!("<toast><visual><binding template=\"ToastGeneric\"><text>{titulo}</text><text>{texto}</text></binding></visual>{acoes}</toast>")
    }
}

struct Lote {
    linhas: Vec<String>,
    quando: f64,
}

/// Votos disponíveis em várias contas viram um aviso só.
struct Votos {
    contas: BTreeSet<usize>,
    texto: String,
    quando: f64,
}

/// `setTimeout` da saúde da página, no relógio que não volta.
struct Temporizador {
    id: u64,
    conta: usize,
    acao: TimerAcao,
    quando: f64,
}

pub(crate) struct Avisador {
    regras: Alertas,
    objetivos: AlertasObjetivos,
    lotes: [Option<Lote>; CONTAS],
    votos: Option<Votos>,
    /// Voto disponível já avisado.
    voto_mostrado: [bool; CONTAS],
    /// Próximas 18h de Brasília.
    diario: f64,
    vez: Option<f64>,
    rede: Option<f64>,
    /// O Windows já disse que havia rede. Sem isto, um computador em que a resposta é sempre "não" cobriria os jogos.
    ja_houve_rede: bool,
    /// Lives oficiais já vistas; None antes da primeira informação do jogo.
    lives: Option<BTreeSet<String>>,
    /// Conexão do jogo → lives que ela via no ar.
    lives_por_conexao: BTreeMap<(usize, u64, String), BTreeSet<String>>,
    /// Dia da Torre em que cada conta já foi lembrada (o `reminded` de `torre-dia.js`).
    torre_avisada: [Option<String>; CONTAS],
    /// Dia do Passe em que o lembrete das 21h já foi conferido (o `remindedDay` de `passe.js`).
    passe_avisado: Option<String>,
    /// Dia do Passe e a última ficha antes da primeira consulta feita a partir das 21h: só selos de consultas depois
    /// dela decidem o lembrete.
    passe_rodada: Option<(String, u64)>,
    temporizadores: Vec<Temporizador>,
    serie: u64,
    /// O pedido que está sendo atendido só terá resposta depois.
    adiada: Option<u64>,
    /// Pedidos de telas ainda sem resposta.
    esperando: BTreeSet<u64>,
    /// Motivos de falha já anotados, e quando.
    falhas_de_notificacao: BTreeMap<String, f64>,
    /// Resumos por dia e por semana no celular: um envio de cada vez. Com número, foi a pessoa que pediu o teste.
    resumos: Despachante,
    rodada: Option<(Rodada, Option<u64>)>,
    resumos_falharam: bool,
    /// Resumo do estoque a cada 6 h: tentativas no ar, por conta.
    estoque: ResumoEstoque,
    tentativas: BTreeMap<u64, usize>,
}

/// As duas listas do resumo de estoque nas preferências.
const LISTAS_DO_ESTOQUE: [&str; 2] = ["estoqueResumoAt", "estoqueResumoTentativaEm"];

/// Só anota que há o que gravar: quem grava é o núcleo, depois.
#[derive(Default)]
struct Anotou(bool);
impl Persistencia for Anotou {
    fn gravar(&mut self, _: &Js) -> Result<(), ()> {
        self.0 = true;
        Ok(())
    }
    fn avisar(&mut self, _: &str) {}
}

impl Avisador {
    pub fn novo(agora: f64) -> Avisador {
        Avisador {
            regras: Alertas::default(),
            objetivos: AlertasObjetivos::new(),
            lotes: Default::default(),
            votos: None,
            voto_mostrado: [false; CONTAS],
            diario: next_daily(18.0, agora),
            vez: None,
            rede: None,
            ja_houve_rede: false,
            lives: None,
            lives_por_conexao: BTreeMap::new(),
            torre_avisada: Default::default(),
            passe_avisado: None,
            passe_rodada: None,
            temporizadores: Vec::new(),
            serie: 0,
            adiada: None,
            esperando: BTreeSet::new(),
            falhas_de_notificacao: BTreeMap::new(),
            resumos: Despachante::default(),
            rodada: None,
            resumos_falharam: false,
            estoque: ResumoEstoque::default(),
            tentativas: BTreeMap::new(),
        }
    }

    fn proximo(&mut self) -> u64 {
        self.serie += 1;
        self.serie
    }
}

/// O que a saúde da página decidiu, para aplicar depois de ela terminar.
struct CtxDaSaude {
    agora: i64,
    alertas: bool,
    auto_recuperar: bool,
    online: bool,
    serie: u64,
    linhas: Vec<(bool, String)>,
    avisos: Vec<String>,
    agendados: Vec<(u64, TimerAcao, i64)>,
    cancelados: Vec<u64>,
    recarregar: bool,
}

impl Ctx for CtxDaSaude {
    fn alertas(&self) -> bool {
        self.alertas
    }
    fn auto_recuperar(&self) -> bool {
        self.auto_recuperar
    }
    fn online(&self) -> bool {
        self.online
    }
    fn recarregar(&mut self) {
        self.recarregar = true;
    }
    fn notificar(&mut self, mensagem: &str) {
        self.avisos.push(mensagem.into());
    }
    fn mudou(&mut self) {}
    fn registrar(&mut self, tipo: &str, mensagem: &str, detalhe: Option<&str>) {
        let detalhe = detalhe.filter(|d| !d.is_empty()).map(|d| format!(" ({d})")).unwrap_or_default();
        self.linhas.push(if tipo == "falha" { (true, format!(": {mensagem}{detalhe}")) } else { (false, format!(" voltou: {mensagem}")) });
    }
    fn agora(&self) -> i64 {
        self.agora
    }
    fn agendar(&mut self, acao: TimerAcao, delay_ms: i64) -> u64 {
        self.serie += 1;
        self.agendados.push((self.serie, acao, delay_ms));
        self.serie
    }
    fn cancelar(&mut self, id: u64) {
        self.cancelados.push(id);
    }
}

/// `valor !== false`.
fn nao_desligado(v: &Value) -> bool {
    *v != Value::Bool(false)
}

/// Objeto em que toda chave é conhecida e todo valor é liga/desliga.
pub(crate) fn so_chaves(v: &Value, conhecida: impl Fn(&str) -> bool) -> bool {
    v.as_object().is_some_and(|o| o.iter().all(|(k, x)| conhecida(k) && x.is_boolean()))
}

impl Nucleo {
    // ---- decisões ----

    /// O "Não incomodar" vale agora para este tipo? Shiny e lendário nunca ficam em silêncio.
    pub(crate) fn em_silencio(&self, tipo: &str) -> bool {
        let minuto = ((self.mundo.agora() / 60_000.0).floor() as i64 + i64::from(self.mundo.fuso())).rem_euclid(1440);
        quiet_hours::silences(&self.config["quietHours"], &json!([tipo]), &json!({ "h": minuto / 60, "m": minuto % 60 }))
    }

    fn conta_avisa_no_windows(&self, i: usize) -> bool {
        nao_desligado(&self.config["accountAlerts"]["windows"][i])
    }

    /// `quietHolds(alertChannels(...))`: segura só o que avisaria em algum lugar com as opções da pessoa.
    pub(crate) fn segura(&self, conta: Option<usize>, tipo: &str) -> bool {
        let windows = conta.is_none_or(|i| self.conta_avisa_no_windows(i)) && nao_desligado(&self.config["alerts"]) && sim(&self.config["notify"][tipo]);
        (windows || self.sai_no_celular(conta, tipo)) && self.em_silencio(tipo)
    }

    /// `allowed` de `src/monitor.js`.
    fn notifica(&self, tipo: &str) -> bool {
        let ligado = &self.config["notify"][tipo];
        nao_desligado(&self.config["alerts"]) && if matches!(tipo, "liveEnded" | "estoque") { sim(ligado) } else { nao_desligado(ligado) }
    }

    // ---- saída ----

    fn guardar_aviso(&mut self, conta: Option<usize>, tipo: &str, texto: &str, silenciado: bool) {
        let item = leitura::item(self.mundo.agora(), conta, tipo, texto, silenciado);
        self.recentes.push_front(item);
        self.recentes.truncate(RECENTES);
    }

    /// `remember`: guarda na Atividade e manda para o celular. Devolve se ficou em silêncio.
    fn lembrar(&mut self, conta: Option<usize>, tipo: &str, texto: &str, titulo_fixo: bool) -> bool {
        let silenciado = self.segura(conta, tipo);
        self.guardar_aviso(conta, tipo, texto, silenciado);
        if !silenciado {
            self.encaminhar(conta, tipo, texto, titulo_fixo, None);
        }
        silenciado
    }

    /// `showNotification(..., alert = true)`: com avisos privados, sai sem detalhe nenhum.
    fn notificar(&mut self, titulo: &str, texto: &str, conta: Option<usize>) {
        if conta.is_some_and(|i| !self.conta_avisa_no_windows(i)) {
            return;
        }
        if self.bloqueado() {
            return self.pedir(Efeito::Notificar(Notificacao { titulo: APP.into(), texto: SEM_DETALHES.into(), conta: None, espera: None, geracao: None, acao: None }));
        }
        let saida = quiet_hours::outing(&self.config["privateAlerts"], &titulo.into(), &texto.into());
        let campo = |k: &str| saida[k].as_str().unwrap_or_default().to_string();
        self.pedir(Efeito::Notificar(Notificacao { titulo: campo("title"), texto: campo("text"), conta, espera: None, geracao: Some(self.trava.geracao()), acao: None }));
    }

    /// Aviso das lives no app na troca de canal: entra na Atividade e vira notificação do Windows.
    /// Respeita o silêncio, a privacidade e o interruptor geral de avisos; o botão "Trocar" vai junto no XML.
    pub(crate) fn avisar_troca_lives(&mut self, texto: &str, acao: Option<AcaoNotificacao>) {
        let silenciado = self.em_silencio("lives");
        self.guardar_aviso(None, "lives", texto, silenciado);
        if silenciado || self.bloqueado() || !nao_desligado(&self.config["alerts"]) {
            return;
        }
        let saida = quiet_hours::outing(&self.config["privateAlerts"], &Value::from(APP), &Value::from(texto));
        let campo = |k: &str| saida[k].as_str().unwrap_or_default().to_string();
        self.pedir(Efeito::Notificar(Notificacao { titulo: campo("title"), texto: campo("text"), conta: None, espera: None, geracao: Some(self.trava.geracao()), acao }));
    }

    /// `push`: Atividade e notificação, até 4 linhas por conta a cada 4 s.
    fn avisar(&mut self, conta: Option<usize>, tipo: &str, texto: &str) {
        if self.lembrar(conta, tipo, texto, false) || !self.notifica(tipo) {
            return;
        }
        let Some(i) = conta else { return self.notificar(APP, texto, None) };
        let quando = self.mundo.mono() + LOTE_MS;
        self.avisador.lotes[i].get_or_insert_with(|| Lote { linhas: Vec::new(), quando }).linhas.push(texto.into());
    }

    fn nome(&self, i: usize) -> String {
        self.config["names"][i].as_str().unwrap_or_default().into()
    }

    /// O que a leitura do jogo viu numa conta.
    pub(crate) fn acontecimentos(&mut self, i: usize, novos: Vec<Acontecimento>) {
        for a in novos {
            // Problema confirmado sai na hora e com título próprio.
            if a.tipo == "quedas" {
                if !self.lembrar(Some(i), "quedas", &a.texto, false) && self.notifica("quedas") {
                    self.notificar(&format!("{} precisa de atenção", self.nome(i)), &a.texto, Some(i));
                }
                continue;
            }
            self.avisar(Some(i), &a.tipo, &a.texto);
            if a.tipo == "drop" {
                self.avaliar_regras(i, &json!({ "drop": true }));
            }
        }
    }

    // ---- estoque ----

    fn listas_do_estoque(&self) -> Js {
        let listas: serde_json::Map<_, _> = LISTAS_DO_ESTOQUE.iter().map(|k| (k.to_string(), self.config[*k].clone())).collect();
        para_dados(&listas.into()).unwrap_or_default()
    }

    fn guardar_listas_do_estoque(&mut self, prefs: &Js) {
        let prefs = de_dados(prefs);
        self.mudar_mesmo_sem_gravar(|c| LISTAS_DO_ESTOQUE.iter().for_each(|k| c[*k] = prefs[*k].clone()));
    }

    /// Lê a resposta da página com o que o estoque precisa saber: se avisa, e se o resumo de 6 h pode sair agora.
    pub(crate) fn ler_com_estoque(&mut self, i: usize, ler: impl FnOnce(&mut Leitura, bool, &mut dyn Resumo) -> Lida) -> Lida {
        let avisar = self.notifica("estoque") || self.celular_quer("estoque");
        let (ligado, destino) = (self.celular_quer("estoqueResumo"), self.canal_pronto() && self.sai_no_celular(Some(i), "estoqueResumo"));
        let silencio = self.segura(Some(i), "estoqueResumo");
        let (mut prefs, mut anotou) = (self.listas_do_estoque(), Anotou::default());
        let mut contrato = self.avisador.estoque.contrato(&mut prefs, i as i64, &mut anotou);
        (contrato.ligado, contrato.destino_ok, contrato.silenciado) = (ligado, Ok(destino), Ok(silencio));
        let lida = ler(&mut self.contas[i].leitura, avisar, &mut contrato);
        if anotou.0 {
            self.guardar_listas_do_estoque(&prefs); // A tentativa vai para o disco antes de a mensagem sair.
        }
        lida
    }

    /// Mensagens do estoque. O resumo de 6 h só vai para o celular e a Atividade.
    pub(crate) fn avisar_estoque(&mut self, i: usize, mensagens: Vec<String>) {
        for m in mensagens {
            let texto = format!("Conta {}: {m}", i + 1);
            if m.starts_with(RESUMO_DO_ESTOQUE) {
                let tentativa = self.contas[i].leitura.tentativa_de_resumo();
                if let Some(t) = tentativa {
                    self.avisador.tentativas.insert(t, i);
                }
                self.guardar_aviso(Some(i), "estoqueResumo", &texto, false); // O silêncio já foi conferido acima.
                self.encaminhar(Some(i), "estoqueResumo", &texto, true, tentativa);
            } else if !self.lembrar(Some(i), "estoque", &texto, true) && self.notifica("estoque") {
                self.notificar(APP, &texto, Some(i));
            }
        }
    }

    /// O resumo foi aceito pelo serviço, ou não: só aceito conta como enviado. Recusado, tenta de novo em 10 min.
    pub(crate) fn resumo_do_estoque_respondido(&mut self, tentativa: u64, ok: bool) {
        let Some(i) = self.avisador.tentativas.remove(&tentativa) else { return };
        let (mut prefs, mut anotou, agora) = (self.listas_do_estoque(), Anotou::default(), self.mundo.agora());
        self.avisador.estoque.confirmar(&mut prefs, i as i64, Some(tentativa), ok, agora, &mut anotou);
        if anotou.0 {
            self.guardar_listas_do_estoque(&prefs);
        }
    }

    // ---- resumos por dia e por semana ----

    /// `summaries(test)`. `espera`: a pessoa pediu um teste agora.
    fn comecar_resumos(&mut self, espera: Option<u64>) {
        let pronto = self.canal_pronto();
        match self.avisador.resumos.iniciar(espera.is_some(), !pronto) {
            Some(rodada) => {
                self.avisador.rodada = Some((rodada, espera));
                self.seguir_resumos();
            }
            None => espera.into_iter().for_each(|e| self.responder(e, Ok(()))),
        }
    }

    /// Manda o próximo resumo da rodada, ou a encerra. Chamado de novo quando o serviço responde.
    pub(crate) fn seguir_resumos(&mut self) {
        let Some((mut rodada, espera)) = self.avisador.rodada.take() else { return };
        let fim = loop {
            let prefs = Prefs {
                resumo: &self.config["periodSummary"],
                privado: sim(&self.config["privateAlerts"]),
                contas: self.quantas(),
                silencio: self.em_silencio(""),
                canal_pronto: self.canal_pronto(),
                agora: self.mundo.agora(),
                minutos: self.mundo.fuso(),
            };
            match self.guardados.proximo_resumo(&mut self.avisador.resumos, &mut rodada, &prefs) {
                Ok(Some(texto)) if self.mandar_resumo(&texto) => {
                    self.avisador.rodada = Some((rodada, espera));
                    return;
                }
                Ok(Some(_)) => {}
                Ok(None) => break Ok(()),
                Err(e) => break Err(e),
            }
        };
        self.avisador.resumos.encerrar(rodada);
        // Tenta de novo a cada 20 s; o registro recebe só a primeira falha.
        if let (Err(e), false) = (&fim, self.avisador.resumos_falharam) {
            self.anotar("aviso", "resumo", &format!("O resumo no celular não saiu ({e})"));
        }
        self.avisador.resumos_falharam = fim.is_err();
        if let Some(espera) = espera {
            self.responder(espera, fim);
        }
    }

    /// Regras de aviso da pessoa (`evaluateRules`).
    pub(crate) fn avaliar_regras(&mut self, i: usize, dados: &Value) {
        if self.bloqueado() {
            return;
        }
        let mono = self.mundo.mono();
        for a in self.avisador.regras.sample(&self.config["alertRules"], &i.into(), dados, mono) {
            if !self.lembrar(Some(i), a.tipo, &a.texto, true) && self.notifica(a.tipo) {
                self.notificar(&format!("Conta {}", i + 1), &a.texto, Some(i));
            }
        }
    }

    /// Travou: as contagens das regras recomeçam depois.
    pub(crate) fn interromper_regras(&mut self) {
        self.avisador.regras.interrupt(None, None);
    }

    /// `checkVote`. A leitura já separa um voto de verdade de uma saída para o login.
    pub(crate) fn conferir_voto(&mut self, i: usize) {
        let agora = self.mundo.agora();
        let (disponivel, votou) = (self.contas[i].leitura.voto_disponivel(), self.contas[i].leitura.tomar_voto());
        if disponivel && !std::mem::replace(&mut self.avisador.voto_mostrado[i], true) {
            self.avisar_voto(i, "🗳 Voto disponível no IdleHub");
        }
        if votou {
            // A pessoa votou no site: só a hora é guardada.
            self.avisador.voto_mostrado[i] = false;
            self.mudar_mesmo_sem_gravar(|c| c["votedAt"][i] = crate::js::numero(agora));
        }
        if self.config["votedAt"][i].as_f64().is_some_and(|t| t > 0.0 && agora - t >= VOTO_MS) {
            self.avisador.voto_mostrado[i] = true;
            self.mudar_mesmo_sem_gravar(|c| c["votedAt"][i] = 0.into());
            self.avisar_voto(i, "🗳 Voto liberado de novo no IdleHub (24 h desde o último)");
        }
    }

    fn avisar_voto(&mut self, i: usize, texto: &str) {
        if self.lembrar(Some(i), "reminders", &format!("{texto}."), false) {
            return; // Em silêncio: não entra no aviso do grupo.
        }
        let quando = self.mundo.mono() + LOTE_MS;
        self.avisador.votos.get_or_insert_with(|| Votos { contas: BTreeSet::new(), texto: texto.into(), quando }).contas.insert(i);
    }

    /// `updateLives`: o jogo informa as lives oficiais no ar. Abrir uma live é de outra etapa.
    pub(crate) fn conferir_lives(&mut self) {
        let agora = self.mundo.agora();
        let abertas: Vec<usize> = (0..CONTAS).filter(|&i| self.contas[i].aberta).collect();
        self.conferir_lives_que_acabaram(&abertas, agora);
        let (mut vistas, mut conhecidas) = (Vec::<(String, String)>::new(), false);
        for &i in &abertas {
            let lives = self.contas[i].leitura.lives();
            for (chave, rede) in [("twitch", "Twitch"), ("kick", "Kick")] {
                let Some(lista) = lives[chave].as_array() else { continue };
                conhecidas = true;
                for nome in lista.iter().filter_map(|c| c["name"].as_str()) {
                    let id = format!("{chave}:{nome}");
                    if !vistas.iter().any(|(k, _)| *k == id) {
                        vistas.push((id, format!("🎥 {nome} entrou ao vivo na {rede} (live oficial do PokeIdle).")));
                    }
                }
            }
        }
        if !conhecidas {
            return;
        }
        let antes = self.avisador.lives.replace(vistas.iter().map(|(k, _)| k.clone()).collect());
        if let Some(antes) = antes {
            for (_, texto) in vistas.iter().filter(|(k, _)| !antes.contains(k)) {
                self.avisar(None, "lives", texto);
            }
        }
    }

    /// `updateEnded`: a mesma conexão precisa ter visto a live no ar e depois fora do ar.
    fn conferir_lives_que_acabaram(&mut self, abertas: &[usize], agora: f64) {
        if !sim(&self.config["notify"]["liveEnded"]) && !self.celular_quer("liveEnded") {
            self.avisador.lives_por_conexao.clear();
            return;
        }
        let (mut novas, mut no_ar, mut acabaram) = (BTreeMap::new(), BTreeSet::new(), Vec::<String>::new());
        for &i in abertas {
            let Some(s) = self.contas[i].leitura.sinais_de_live(agora) else { continue };
            let lista = |k: &str| s[k].as_array().into_iter().flatten().filter_map(Value::as_str).map(String::from).collect::<BTreeSet<_>>();
            // O número da conexão recomeça quando a conta é ligada de novo: a abertura separa uma da outra.
            let conexao = (i, self.contas[i].abertura, s["connection"].to_string());
            let online = lista("online");
            for id in lista("offline") {
                if self.avisador.lives_por_conexao.get(&conexao).is_some_and(|a| a.contains(&id)) && !acabaram.contains(&id) {
                    acabaram.push(id);
                }
            }
            no_ar.extend(online.iter().cloned());
            novas.insert(conexao, online);
        }
        self.avisador.lives_por_conexao = novas;
        for id in acabaram.into_iter().filter(|id| !no_ar.contains(id)) {
            let rede = if id.starts_with("kick:") { "Kick" } else { "Twitch" };
            self.avisar(None, "liveEnded", &format!("🎥 Uma live oficial do PokeIdle terminou na {rede}."));
        }
    }

    // ---- saúde da página ----

    pub(crate) fn cuidar(&mut self, i: usize, f: impl FnOnce(&mut Saude, &mut dyn Ctx)) {
        let mut ctx = CtxDaSaude {
            agora: self.mundo.agora() as i64,
            alertas: nao_desligado(&self.config["alerts"]),
            // A recuperação automática saiu das telas (e do app atual): um `true` antigo não pode recarregar páginas sem
            // controle visível para desligar.
            auto_recuperar: false,
            online: self.mundo.online(),
            serie: self.avisador.serie,
            linhas: Vec::new(),
            avisos: Vec::new(),
            agendados: Vec::new(),
            cancelados: Vec::new(),
            recarregar: false,
        };
        f(&mut self.contas[i].saude, &mut ctx);
        let mono = self.mundo.mono();
        self.avisador.serie = ctx.serie;
        self.avisador.temporizadores.extend(ctx.agendados.into_iter().map(|(id, acao, ms)| Temporizador { id, conta: i, acao, quando: mono + ms as f64 }));
        self.avisador.temporizadores.retain(|t| !ctx.cancelados.contains(&t.id));
        for (falha, texto) in ctx.linhas {
            // No registro a conta aparece pelo número, nunca pelo nome.
            self.anotar(if falha { "erro" } else { "info" }, "conta", &format!("Conta {:02}{texto}", i + 1));
        }
        for texto in ctx.avisos {
            if self.conta_avisa_no_windows(i) && self.em_silencio("quedas") {
                self.guardar_aviso(Some(i), "quedas", &format!("⚠️ {texto}"), true);
            } else {
                self.notificar(&format!("{} precisa de atenção", self.nome(i)), &texto, Some(i));
            }
        }
        if ctx.recarregar {
            self.contas[i].aviso.clear();
            self.contas[i].situacao = "Recarregando…".into();
            self.pedir(Efeito::Recarregar { conta: i, sem_cache: false });
        }
        self.pedir(Efeito::Publicar);
    }

    fn vencer_temporizadores(&mut self, mono: f64) {
        // Cada disparo só marca outro para daqui a 15 s ou mais: o laço termina.
        while let Some(k) = self.avisador.temporizadores.iter().position(|t| t.quando <= mono) {
            let t = self.avisador.temporizadores.remove(k);
            self.cuidar(t.conta, |s, ctx| match t.acao {
                TimerAcao::Tentativa => s.disparo_tentativa(ctx),
                TimerAcao::Estavel => s.disparo_estavel(ctx),
            });
        }
    }

    /// A conta foi desligada, ligada ou ficou sem proteção: nada da página antiga pode agir ou avisar depois.
    pub(crate) fn esquecer_avisos(&mut self, i: usize) {
        self.avisador.temporizadores.retain(|t| t.conta != i);
        self.avisador.regras.interrupt(Some(i as f64), None);
        self.avisador.lotes[i] = None;
        self.avisador.voto_mostrado[i] = false;
    }

    fn conferir_rede(&mut self) {
        if self.mundo.online() {
            self.avisador.ja_houve_rede = true;
        } else if self.avisador.ja_houve_rede {
            for i in (0..CONTAS).filter(|&i| self.contas[i].aberta).collect::<Vec<_>>() {
                self.cuidar(i, |s, ctx| s.falha(ctx, SEM_REDE, true, None));
            }
        }
    }

    /// Marca a Torre de hoje como feita quando o jogo confirmou, nesta conexão, que a conta está na Torre.
    pub(crate) fn marcar_torre_feita(&mut self, i: usize, agora: f64) {
        let Ok(dia) = torre_day_key(agora as i64) else { return };
        if i >= self.quantas() || !self.contas[i].aberta || !self.contas[i].leitura.na_torre(agora) {
            return;
        }
        if self.config["torreAuto"]["done"][i].as_str() == Some(dia.as_str()) {
            return;
        }
        // O app atual guarda e tenta salvar; falha de disco não desfaz o que já foi visto na sessão.
        self.mudar_mesmo_sem_gravar(|c| c["torreAuto"]["done"][i] = dia.into());
    }

    /// Uma consulta vai sair com a ficha seguinte a `ficha`. A primeira do dia a partir das 21h abre a rodada do Passe.
    pub(crate) fn marcar_rodada_do_passe(&mut self, ficha: u64) {
        let agora = self.mundo.agora();
        if !agora.is_finite() {
            return;
        }
        let ms = agora as i64;
        let (Ok(dia), Some(hora)) = (day_key(ms), hour_of(ms)) else { return };
        if hora >= PASSE_LEMBRETE_HORA && self.avisador.passe_rodada.as_ref().is_none_or(|(d, _)| *d != dia) {
            self.avisador.passe_rodada = Some((dia, ficha));
        }
    }

    fn ja_avisado(&self, tipo: &str, i: usize, dia: &str) -> bool {
        self.config[AVISADOS][tipo][i].as_str() == Some(dia)
    }

    /// Guarda o dia avisado destas contas. Sem disco, fica na memória até fechar (a falha vai para o registro).
    fn guardar_avisados(&mut self, tipo: &str, contas: &[usize], dia: &str) {
        self.mudar_mesmo_sem_gravar(|c| {
            if !c[AVISADOS].is_object() {
                c[AVISADOS] = json!({});
            }
            let lista = &mut c[AVISADOS][tipo];
            if !lista.as_array().is_some_and(|l| l.len() == CONTAS) {
                *lista = Value::Array(vec!["".into(); CONTAS]);
            }
            for &i in contas {
                lista[i] = dia.into();
            }
        });
    }

    /// `torreDia.tick()`: um lembrete por conta e por dia da Torre, no horário escolhido.
    fn lembrar_torre(&mut self, dia: &str, since: i64) {
        let mut pendentes: Vec<usize> = Vec::new();
        for i in 0..self.quantas() {
            if !self.contas[i].aberta || !self.contas[i].leitura.jogo_visto() {
                continue;
            }
            let lembrar = self.config["torreAuto"]["remind"][i] != Value::Bool(false);
            let hora = inteiro(&self.config["torreAuto"]["remindHour"][i], 0, 23).unwrap_or(TORRE_LEMBRETE_PADRAO) as i64;
            let depois_da_renovacao = ((hora - TORRE_RESET_HORA + 24) % 24) * HORA_MS;
            if !lembrar || self.avisador.torre_avisada[i].as_deref() == Some(dia) || since < depois_da_renovacao {
                continue;
            }
            self.avisador.torre_avisada[i] = Some(dia.to_string());
            if self.config["torreAuto"]["done"][i].as_str() != Some(dia) && !self.ja_avisado("torre", i, dia) {
                pendentes.push(i);
            }
        }
        if pendentes.is_empty() {
            return;
        }
        self.guardar_avisados("torre", &pendentes, dia);
        let nomes: Vec<&str> = pendentes.iter().map(|&i| self.config["names"][i].as_str().unwrap_or_default()).collect();
        let texto = format!("🗼 O app não viu a Torre de hoje ser feita (renova às 18:00): {}", nomes.join(", "));
        let conta = (pendentes.len() == 1).then_some(pendentes[0]);
        self.avisar(conta, "reminders", &texto);
        self.pedir(Efeito::Publicar);
    }

    /// `passe.checkReminder()`: às 21h de Brasília, uma vez por dia, as contas com o prêmio do Passe ainda não pego.
    fn lembrar_passe(&mut self, dia: &str, hora: f64) {
        if hora < PASSE_LEMBRETE_HORA || self.avisador.passe_avisado.as_deref() == Some(dia) {
            return;
        }
        // Só selos lidos a partir das 21h, pela página atual: o app atual decide depois da rodada de leitura (`refreshAll`),
        // e um selo de antes da hora pode ser de um prêmio já pego ou de uma conta que saiu.
        let Some(desde) = self.avisador.passe_rodada.as_ref().filter(|(d, _)| d == dia).map(|(_, f)| *f) else { return };
        let abertas: Vec<usize> = (0..CONTAS).filter(|&i| self.contas[i].aberta).collect();
        if abertas.iter().any(|&i| self.contas[i].leitura.passe_depois_de(desde).is_none()) {
            return; // Espera saber de todas as contas abertas, como o app atual.
        }
        self.avisador.passe_avisado = Some(dia.to_string());
        let pendentes: Vec<usize> = abertas
            .iter()
            .copied()
            .filter(|&i| self.contas[i].leitura.passe_depois_de(desde) == Some("pronto") && self.config["passeRemind"][i] != Value::Bool(false))
            .filter(|&i| !self.ja_avisado("passe", i, dia))
            .collect();
        if pendentes.is_empty() {
            return;
        }
        self.guardar_avisados("passe", &pendentes, dia);
        let nomes: Vec<&str> = pendentes.iter().map(|&i| self.config["names"][i].as_str().unwrap_or_default()).collect();
        let texto = format!("🎟 Passe de hoje ainda não pego (o dia vira à meia-noite e a trilha volta ao Dia 1): {}", nomes.join(", "));
        let conta = (pendentes.len() == 1).then_some(pendentes[0]);
        self.avisar(conta, "reminders", &texto);
        self.pedir(Efeito::Publicar);
    }

    /// O que tem hora marcada. Chamado por [`Nucleo::bater`], cerca de uma vez por segundo.
    pub(crate) fn bater_avisos(&mut self) {
        let (agora, mono) = (self.mundo.agora(), self.mundo.mono());
        self.vencer_temporizadores(mono);
        self.bater_celular();
        if mono - *self.avisador.rede.get_or_insert(mono) >= REDE_MS {
            self.avisador.rede = Some(mono);
            self.conferir_rede();
        }
        for i in 0..CONTAS {
            if let Some(l) = self.avisador.lotes[i].take_if(|l| mono >= l.quando) {
                let mut texto = l.linhas[..l.linhas.len().min(LINHAS_DO_LOTE)].join("\n");
                if l.linhas.len() > LINHAS_DO_LOTE {
                    texto += &format!("\n+{} outros avisos", l.linhas.len() - LINHAS_DO_LOTE);
                }
                self.notificar(&self.nome(i), &texto, Some(i));
            }
        }
        if let Some(v) = self.avisador.votos.take_if(|v| mono >= v.quando) {
            if self.notifica("reminders") {
                let nomes: Vec<String> = v.contas.iter().map(|&i| self.nome(i)).collect();
                let unica = v.contas.first().copied().filter(|_| v.contas.len() == 1);
                self.notificar(APP, &format!("{}: {}.", v.texto, nomes.join(", ")), unica);
            }
        }
        if agora >= self.avisador.diario {
            self.avisar(None, "reminders", "⏰ 18h: a Torre Eterna renovou (tentativa nova) e o prêmio do Boss trocou.");
            self.avisador.diario = next_daily(18.0, agora);
            self.pedir(Efeito::Publicar);
        } else if self.avisador.diario - agora > DIA_MS + 1_000.0 {
            self.avisador.diario = next_daily(18.0, agora); // O relógio do computador foi atrasado.
        }
        // Lembretes por conta da Torre e do Passe (só notificação, sem tocar no jogo). Relógio em ms inteiros, como o
        // `Date.now()` do app atual.
        if agora.is_finite() {
            let ms = agora as i64;
            if let (Ok(dia), Some(reset)) = (torre_day_key(ms), next_torre_reset(ms)) {
                for i in 0..self.quantas() {
                    self.marcar_torre_feita(i, agora);
                }
                let since = ms - (reset - DIA_I64_MS);
                self.lembrar_torre(&dia, since);
            }
            if let (Ok(dia), Some(hora)) = (day_key(ms), hour_of(ms)) {
                self.lembrar_passe(&dia, hora);
            }
        }
        if mono - *self.avisador.vez.get_or_insert(mono) >= VEZ_MS {
            self.avisador.vez = Some(mono);
            self.comecar_resumos(None);
            for texto in self.avisador.objetivos.tick(agora, &self.config["objectives"]["tasks"]) {
                self.avisar(None, "objetivos", &texto);
                self.pedir(Efeito::Publicar);
            }
        }
    }

    // ---- pedidos que só têm resposta depois ----

    /// O pedido em atendimento espera algo de fora. A resposta sai em [`Efeito::Responder`] com este número.
    pub(crate) fn adiar(&mut self) -> u64 {
        let id = self.avisador.proximo();
        self.avisador.adiada = Some(id);
        self.avisador.esperando.insert(id);
        id
    }

    /// Depois de um [`Nucleo::comando`] aceito: se houver número, a tela só pode receber a resposta de [`Efeito::Responder`].
    pub fn tomar_espera(&mut self) -> Option<u64> {
        self.avisador.adiada.take()
    }

    /// Travou: toda tela que esperava recebe a recusa agora. O resultado que chegar depois, mesmo com o app já destravado, não
    /// encontra ninguém esperando (o `lockEpoch` do app atual).
    pub(crate) fn recusar_esperas(&mut self) {
        for espera in std::mem::take(&mut self.avisador.esperando) {
            self.pedir(Efeito::Responder { espera, resposta: Err(BLOQUEADO.into()) });
        }
    }

    pub(crate) fn responder(&mut self, espera: u64, r: Result<(), String>) {
        if !self.avisador.esperando.remove(&espera) {
            return;
        }
        let resposta = if self.bloqueado() { Err(BLOQUEADO.into()) } else { r.map(|_| self.estado()) };
        self.pedir(Efeito::Responder { espera, resposta });
    }

    /// Resultado de [`Efeito::Notificar`]. O registro recebe cada motivo de falha uma vez por hora. Um aceite no meio não
    /// recomeça a conta: o Windows pode aceitar a notificação e só depois dizer que ela falhou.
    pub fn notificacao_mostrada(&mut self, espera: Option<u64>, r: Result<(), String>) {
        if let Err(e) = &r {
            let (mono, anotadas) = (self.mundo.mono(), &mut self.avisador.falhas_de_notificacao);
            anotadas.retain(|_, desde| mono - *desde < FALHA_REPETIDA_MS);
            if !anotadas.contains_key(e) {
                anotadas.insert(e.clone(), mono);
                self.anotar("aviso", "avisos", &format!("O Windows não mostrou a notificação ({e})"));
            }
        }
        if let Some(espera) = espera {
            self.responder(espera, r.map_err(|e| format!("O Windows não mostrou a notificação: {e}.")));
        }
    }

    /// Os avisos de antes do bloqueio continuam na central do Windows. A thread das notificações segue tentando.
    pub fn notificacoes_ficaram(&mut self, motivo: &str) {
        self.anotar("erro", "bloqueio", &format!("Não foi possível tirar as notificações da central do Windows ({motivo}). Novas tentativas seguem enquanto o app estiver bloqueado."));
    }

    /// A pessoa clicou numa notificação (`focusAccount`).
    pub fn notificacao_clicada(&mut self, conta: Option<usize>) {
        match conta.filter(|&i| i < self.quantas() && self.contas[i].aberta) {
            Some(i) if !self.bloqueado() => self.mostrar_conta(i),
            _ => self.pedir_janela(),
        }
    }

    // ---- pedidos das telas ----

    /// Os pedidos da etapa 3. Tudo que muda só vale depois de gravado.
    pub(crate) fn de_avisos(&mut self, nome: &str, valor: Option<&Value>) -> Result<(), String> {
        let nada = Value::Null;
        let v = valor.unwrap_or(&nada);
        let permitido = command_guard::allowed("ui", &nome.into(), valor, false);
        match nome {
            "health-options" => {
                if !v["alerts"].is_boolean() || (v.get("autoRecover").is_some() && !v["autoRecover"].is_boolean()) {
                    return Err(OPCOES_INVALIDAS.into());
                }
                // A recuperação automática antiga não tem controle visível e saiu do app atual: fica sempre desligada,
                // mesmo num pedido antigo com `autoRecover`.
                self.mudar(|c| {
                    c["alerts"] = v["alerts"].clone();
                    c["autoRecover"] = false.into();
                })?;
                for i in (0..CONTAS).filter(|&i| self.contas[i].aberta).collect::<Vec<_>>() {
                    self.cuidar(i, |s, ctx| s.configurar(ctx));
                }
            }
            "notify-options" => {
                if !so_chaves(v, |k| TIPOS.contains(&k)) {
                    return Err(OPCOES_INVALIDAS.into());
                }
                self.mudar(|c| copiar(&mut c["notify"], v))?;
            }
            "quiet-options" => {
                if !permitido {
                    return Err("Opções inválidas.".into());
                }
                let nova = quiet_hours::with_options(&self.config, v).ok_or("O início e o fim não podem ser iguais: a janela ficaria vazia.")?;
                let mudou = self.config["privateAlerts"] != nova["privateAlerts"];
                self.mudar(|c| copiar(c, &nova))?;
                if mudou {
                    self.parar_envios(); // O texto na fila foi montado com a privacidade antiga.
                }
            }
            "alert-rules" => {
                if !permitido {
                    return Err("Regras inválidas.".into());
                }
                let antes = self.config["alertRules"].clone();
                self.mudar(|c| c["alertRules"] = v.clone())?;
                // Uma regra que mudou recomeça a contar; as outras continuam.
                for k in (0..5).filter(|&k| antes.get(k) != v.get(k)) {
                    self.avisador.regras.interrupt(None, Some(k as f64));
                }
            }
            "account-alerts" => {
                let chaves: Vec<&str> = ["windows", "remote"].into_iter().filter(|k| v.get(k).is_some()).collect();
                let Some(i) = conta(&v["id"]).filter(|_| !chaves.is_empty() && chaves.iter().all(|k| v[k].is_boolean())) else {
                    return Err("Opção inválida.".into());
                };
                self.mudar(|c| chaves.iter().for_each(|k| c["accountAlerts"][k][i] = v[k].clone()))?;
                self.descartar_revogados();
            }
            "period-options" => {
                if !permitido {
                    return Err(OPCOES_INVALIDAS.into());
                }
                self.mudar(|c| c["periodSummary"] = v.clone())?;
            }
            "period-test" => {
                if !permitido {
                    return Err(OPCOES_INVALIDAS.into());
                }
                let espera = Some(self.adiar());
                self.comecar_resumos(espera);
            }
            "notify-test" if valor.is_none() => {
                let espera = Some(self.adiar());
                // Teste pedido pela pessoa: funciona mesmo com os avisos desligados.
                self.pedir(Efeito::Notificar(Notificacao { titulo: APP.into(), texto: "Teste: as notificações do Windows estão funcionando.".into(), conta: None, espera, geracao: Some(self.trava.geracao()), acao: None }));
            }
            _ => return Err("Comando inválido".into()),
        }
        Ok(())
    }
}

/// `Object.assign(destino, origem)`.
pub(crate) fn copiar(destino: &mut Value, origem: &Value) {
    for (k, v) in origem.as_object().into_iter().flatten() {
        destino[k] = v.clone();
    }
}
