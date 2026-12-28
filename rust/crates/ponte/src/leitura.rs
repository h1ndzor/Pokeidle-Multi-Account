//! Leitura do jogo de uma conta (a parte de `createMonitor`, em `src/monitor.js`, que só lê): as mensagens que a página
//! recebe do servidor e uma consulta curta à página. Nada aqui envia, clica, recarrega ou troca algo no jogo.
use crate::js::numero;
use dados::estoque_monitor::{painel_de, Estoque, Resumo};
use dados::js::Js;
use monitor::game_watch::EstadoJogo;
use monitor::monitor::{is_slow, place_name};
use regras::jsurl;
use serde_json::{json, Value};
use std::collections::HashSet;

/// O `PROBE` de `src/game-watch.js`, letra por letra (há teste). Só lê a página; não clica, não instala ouvinte nem escreve no jogo.
pub const SONDA: &str = include_str!("sonda.js");
/// O que roda na página: a sonda atrás de uma guarda. Quem consulta confere o endereço antes, mas a página pode trocar
/// entre a conferência e a execução; por isso o próprio documento confere onde está, antes de ler ou guardar qualquer coisa.
/// Fora do jogo a resposta é só "fora do jogo". Mesma regra de [`do_jogo`].
pub const CONSULTA: &str = concat!(
    "(() => { const { protocol, hostname } = location; ",
    "if (protocol !== 'https:' || (hostname !== 'pokeidle.io' && !hostname.endsWith('.pokeidle.io'))) return { inGame: false }; return ",
    include_str!("sonda.js"),
    "\n})()"
);
/// Avisos do protocolo do navegador que interessam. São de leitura: nenhum altera a conexão do jogo.
pub const AVISOS_DE_REDE: [&str; 4] = [CRIADO, RESPONDIDO, QUADRO, FECHADO];
const CRIADO: &str = "Network.webSocketCreated";
const RESPONDIDO: &str = "Network.webSocketHandshakeResponseReceived";
const QUADRO: &str = "Network.webSocketFrameReceived";
const FECHADO: &str = "Network.webSocketClosed";

pub const CONSULTA_MS: f64 = 20_000.0;
/// A resposta da consulta é escrita pela página: maior que isto não é o jogo.
const CONSULTA_MAX: usize = 1_000_000;
const RITMO_A_CADA_MS: f64 = 3_600_000.0;

/// Algo que aconteceu no jogo, para a lista de Atividade.
#[derive(Debug, Clone, PartialEq)]
pub struct Acontecimento {
    pub tipo: String,
    pub texto: String,
}

fn aconteceu(tipo: &str, texto: String) -> Acontecimento {
    Acontecimento { tipo: tipo.into(), texto }
}

/// O endereço é do jogo? Só nele a consulta roda e só dele a conexão é lida: páginas de login ficam de fora.
pub fn do_jogo(endereco: &str) -> bool {
    jsurl::parse(endereco).is_ok_and(|u| (u.protocol == "https:" || u.protocol == "wss:") && (u.hostname == "pokeidle.io" || u.hostname.ends_with(".pokeidle.io")))
}

/// O que fazer com um pedido de consulta, no instante em que ele chega à página.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Consulta {
    /// Rodar este texto na página.
    Rodar(&'static str),
    /// A página não é do jogo: nada roda nela.
    ForaDoJogo,
    /// Outra página está abrindo, e o endereço ainda pode ser o da anterior: nada roda.
    Abrindo,
}

/// `abrindo`: ver [`crate::navegacao::EmCurso`]. `endereco`: o da página, segundo o navegador.
pub fn como_consultar(abrindo: bool, endereco: &str) -> Consulta {
    match (abrindo, do_jogo(endereco)) {
        (true, _) => Consulta::Abrindo,
        (false, true) => Consulta::Rodar(CONSULTA),
        (false, false) => Consulta::ForaDoJogo,
    }
}

/// O `Js` do crate `dados` a partir do JSON comum, e de volta.
pub(crate) fn para_dados(v: &Value) -> Option<Js> {
    Js::parse(&v.to_string()).ok()
}
pub(crate) fn de_dados(v: &Js) -> Value {
    serde_json::from_str(&v.stringify()).unwrap_or_default()
}

/// O que saiu de uma resposta de consulta.
pub enum Lida {
    /// De uma consulta que já não vale: ignorada.
    Velha,
    /// A página não respondeu, ou respondeu algo que não serve.
    Falhou,
    Nova {
        /// Avisos de estoque; o resumo de 6 h é o que começa com [`RESUMO_DO_ESTOQUE`].
        estoque: Vec<String>,
        novos: Vec<Acontecimento>,
    },
}

/// Como o app atual reconhece o resumo de 6 h entre as mensagens do estoque.
pub(crate) const RESUMO_DO_ESTOQUE: &str = "Estoque — ";

#[derive(Default)]
pub struct Leitura {
    jogo: EstadoJogo,
    estoque: Estoque,
    /// Conexão do jogo em leitura, e as de outros endereços.
    conexao: Option<String>,
    alheias: HashSet<String>,
    /// Consulta sem resposta. Uma resposta com outro número é de uma página que já saiu.
    esperando: Option<u64>,
    /// Problema visto nas últimas consultas, e quantas vezes seguidas.
    visto: Option<(String, u32)>,
    problema: Option<(String, String)>,
    ritmo_avisado: Option<f64>,
    /// O botão de votar na consulta anterior desta mesma página, com o jogo aberto.
    voto: Option<bool>,
    votou: bool,
    /// Selo do botão do Passe na última consulta (`'pronto' | 'nada' | 'fora'`). None: ainda não lido.
    passe: Option<&'static str>,
    /// Ficha da consulta desta página que leu o selo do Passe (0: nenhuma). Com ela o lembrete das 21h só decide com um selo
    /// lido a partir da hora, como o `refreshAll` do app atual, e nunca com o de uma página que já saiu.
    passe_ficha: u64,
    /// Chegou algum quadro do jogo desde que a conta abriu (o `games.has` do app atual).
    jogo_visto: bool,
    /// Chegou alguma leitura desde que a conta abriu.
    leu: bool,
    /// O jogo estava aberto na última consulta.
    no_jogo: bool,
    abertas: u64,
    fechadas: u64,
    /// O resultado da última consulta, como no `diagnose` de `src/monitor.js`, e se ainda falta ir para o registro.
    diagnostico: Option<&'static str>,
    diagnostico_novo: bool,
}

/// O `!valor` do JavaScript, ao contrário.
fn verdadeiro(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().is_some_and(|x| x != 0.0 && !x.is_nan()),
        Value::String(t) => !t.is_empty(),
        _ => true,
    }
}

impl Leitura {
    fn adotar(&mut self, id: &str) {
        if self.conexao.as_deref() != Some(id) && !self.alheias.contains(id) {
            self.conexao = Some(id.into());
            self.abertas += 1;
            self.jogo.socket_opened();
        }
    }

    fn diagnosticar(&mut self, situacao: &'static str) {
        if self.diagnostico != Some(situacao) {
            self.diagnostico = Some(situacao);
            self.diagnostico_novo = true;
        }
    }

    /// O resultado da consulta, só quando mudou: vai uma vez para o registro.
    pub fn tomar_diagnostico(&mut self) -> Option<&'static str> {
        std::mem::take(&mut self.diagnostico_novo).then_some(self.diagnostico).flatten()
    }

    /// A página da conta parou de verdade (não um processo auxiliar). Como o `attach` de `src/monitor.js` ao religar:
    /// a conexão antiga é esquecida, mesmo sem o aviso de que fechou, e o estado do jogo começa do zero. A nova é
    /// adotada quando nascer ou pela primeira mensagem do jogo. Raros e histórico ficam fora daqui e não se perdem;
    /// o consumo do estoque também fica, como no app atual.
    pub fn pagina_caiu(&mut self, agora: f64) {
        self.jogo.reset(agora);
        self.conexao = None;
        self.alheias.clear();
        self.esperando = None;
        (self.visto, self.problema) = (None, None);
        self.voto = None;
        self.votou = false;
        self.leu = false;
        self.passe_ficha = 0;
    }

    /// Um dos [`AVISOS_DE_REDE`], com os dados como o navegador os manda.
    pub fn rede(&mut self, metodo: &str, dados: &str, agora: f64, mono: f64) -> Vec<Acontecimento> {
        let Ok(p) = serde_json::from_str::<Value>(dados) else {
            // Mensagem que não se lê: o estado guardado pode estar velho. O `monitor` trava até o jogo mandar tudo de novo.
            if metodo == QUADRO && self.conexao.is_some() {
                self.jogo.on_frame(&"{".into(), agora, mono);
            }
            return Vec::new();
        };
        let Some(id) = p["requestId"].as_str() else { return Vec::new() };
        match metodo {
            CRIADO if p["url"].as_str().is_some_and(do_jogo) => self.adotar(id),
            CRIADO => drop(self.alheias.insert(id.into())),
            RESPONDIDO if self.conexao.is_none() => self.adotar(id),
            QUADRO if p["response"]["opcode"] == 1 => {
                let quadro = &p["response"]["payloadData"];
                // Conexão que já estava aberta quando a leitura ligou: a primeira mensagem do jogo a identifica.
                if self.conexao.is_none() && quadro.as_str().is_some_and(|t| t.starts_with("{\"t\":")) {
                    self.adotar(id);
                }
                if self.conexao.as_deref() == Some(id) {
                    let eventos = self.jogo.on_frame(quadro, agora, mono);
                    self.leu = true;
                    self.jogo_visto = true;
                    let texto = |e: &Value, k: &str| e[k].as_str().unwrap_or_default().to_string();
                    return eventos.iter().map(|e| aconteceu(&texto(e, "type"), texto(e, "text"))).collect();
                }
            }
            FECHADO => {
                self.alheias.remove(id);
                if self.conexao.as_deref() == Some(id) {
                    self.conexao = None;
                    self.fechadas += 1;
                    self.jogo.socket_closed(agora);
                }
            }
            _ => {}
        }
        Vec::new()
    }

    /// Começa uma consulta, se a anterior já respondeu.
    pub fn consultar(&mut self, ficha: u64) -> bool {
        let livre = self.esperando.is_none();
        if livre {
            self.esperando = Some(ficha);
        } else {
            self.diagnosticar("consulta pendente");
        }
        livre
    }

    /// Outra página começou a abrir: a consulta feita à anterior não vale mais.
    pub fn pagina_nova(&mut self) {
        self.esperando = None;
        self.voto = None;
        self.passe_ficha = 0;
    }

    /// A consulta não foi feita porque outra página está abrindo. Não é falha nem "fora do jogo": a próxima tenta de novo.
    /// Devolve se a ficha ainda valia.
    pub fn abrindo(&mut self, ficha: u64) -> bool {
        let valia = self.esperando == Some(ficha);
        if valia {
            self.esperando = None;
            self.diagnosticar("página abrindo");
        }
        valia
    }

    /// Resposta de uma consulta (None = a página não respondeu).
    /// `avisar_estoque`: a pessoa quer os avisos de estoque em algum lugar. `resumo`: ver `dados::estoque_resumo`.
    pub fn resposta(&mut self, ficha: u64, texto: Option<&str>, agora: f64, avisar_estoque: bool, resumo: &mut dyn Resumo) -> Lida {
        if self.esperando != Some(ficha) {
            return Lida::Velha;
        }
        self.esperando = None;
        // Um erro dentro da consulta chega como `null`. Sem dizer se está no jogo, a resposta não serve: não é "fora do jogo".
        let lida = texto.filter(|t| t.len() <= CONSULTA_MAX).and_then(|t| serde_json::from_str::<Value>(t).ok());
        let Some(r) = lida.filter(|r| r["inGame"].is_boolean()) else {
            self.diagnosticar("consulta falhou");
            return Lida::Falhou;
        };
        self.diagnosticar(if r["inGame"] == false {
            "fora do jogo"
        } else if !verdadeiro(&r["session"]) {
            "sem sessão de caça"
        } else {
            "sessão disponível"
        });
        self.jogo.set_probe(&r, agora);
        self.leu = true;
        self.no_jogo = r["inGame"] == true;
        let selo = if r["inGame"] == false {
            Some("fora")
        } else {
            match r["passe"].as_str() {
                Some("pronto") => Some("pronto"),
                Some("nada") => Some("nada"),
                Some("fora") => Some("fora"),
                _ => None,
            }
        };
        if selo.is_some() {
            (self.passe, self.passe_ficha) = (selo, ficha);
        }
        // Só vale com o jogo na tela antes e depois: sair para o login também faz o botão sumir, e isso não é um voto.
        let voto = (r["inGame"] == true).then(|| self.jogo.vote());
        self.votou |= (self.voto, voto) == (Some(true), Some(false));
        self.voto = voto;
        let entrada = self.jogo.entrada_estoque(agora).and_then(|e| para_dados(&e));
        let estoque = self.estoque.ler(entrada.as_ref(), agora, avisar_estoque, Some(resumo));
        let mut novos: Vec<_> = self.conferir_problema(agora).into_iter().collect();
        novos.extend(self.conferir_ritmo(agora));
        Lida::Nova { estoque, novos }
    }

    /// A tentativa de resumo de estoque que a última consulta abriu.
    pub fn tentativa_de_resumo(&self) -> Option<u64> {
        self.estoque.tentativa_resumo()
    }

    /// O jogo estava na tela na última consulta.
    pub fn no_jogo(&self) -> bool {
        self.no_jogo
    }

    /// Selo do Passe lido na última consulta: `'pronto'`, `'nada'` ou `'fora'`. None: ainda não lido.
    pub fn passe(&self) -> Option<&'static str> {
        self.passe
    }

    /// O selo do Passe só se veio de uma consulta desta página com ficha maior que `ficha`.
    pub fn passe_depois_de(&self, ficha: u64) -> Option<&'static str> {
        self.passe.filter(|_| self.passe_ficha > ficha)
    }

    /// Algum quadro do jogo já chegou para esta conta (o `games.has` do app atual).
    pub fn jogo_visto(&self) -> bool {
        self.jogo_visto
    }

    /// A conta está na Torre agora, pela condição do app atual (conexão viva, leitura atual e do mesmo dia da Torre).
    pub fn na_torre(&self, agora: f64) -> bool {
        !self.jogo.tower_confirmada(agora).is_null()
    }

    /// O que as regras de aviso da pessoa olham depois de uma consulta: as taxas, ou que não há leitura do jogo.
    pub fn para_as_regras(&self) -> Value {
        let mut dados = if self.no_jogo { self.jogo.summary() } else { json!({}) };
        dados["missing"] = (!self.no_jogo).into();
        dados
    }

    /// Lives oficiais no ar, segundo o jogo (nulo = ele ainda não informou).
    pub fn lives(&self) -> Value {
        self.jogo.lives()
    }

    /// O que as janelas das lives escolhem: as oficiais ao vivo segundo o jogo (appLives do app atual).
    pub fn lives_do_app(&self, agora: f64) -> Value {
        self.jogo.app_lives(agora)
    }

    /// As plataformas com lista de oficiais válida agora nesta conta (vazia = sem leitura).
    pub fn lives_lidas(&self, agora: f64) -> Vec<&'static str> {
        self.jogo.app_lives_lidas(agora)
    }

    pub fn sinais_de_live(&self, agora: f64) -> Option<Value> {
        self.jogo.live_signals(agora)
    }

    /// Conta tomada ou avisada pelo jogo vale na hora; o resto precisa aparecer em duas consultas seguidas.
    fn conferir_problema(&mut self, agora: f64) -> Option<Acontecimento> {
        let Some(p) = self.jogo.problem(agora) else {
            (self.visto, self.problema) = (None, None);
            return None;
        };
        let (tipo, texto) = (p["kind"].as_str().unwrap_or_default().to_string(), p["text"].as_str().unwrap_or_default().to_string());
        let vezes = self.visto.as_ref().filter(|(t, _)| *t == tipo).map_or(1, |(_, n)| n.saturating_add(1));
        self.visto = Some((tipo.clone(), vezes));
        if vezes < 2 && !matches!(tipo.as_str(), "taken" | "alert") {
            return None;
        }
        let mudou = self.problema.as_ref().is_none_or(|(t, _)| *t != tipo);
        self.problema = Some((tipo, texto.clone()));
        mudou.then(|| aconteceu("quedas", texto))
    }

    fn conferir_ritmo(&mut self, agora: f64) -> Option<Acontecimento> {
        let ritmo = self.jogo.pace(agora).filter(|r| is_slow(Some(r)))?;
        if self.problema.is_some() || self.ritmo_avisado.is_some_and(|t| agora - t < RITMO_A_CADA_MS) {
            return None;
        }
        self.ritmo_avisado = Some(agora);
        Some(aconteceu("lenta", format!("📉 Ritmo caiu: {} abates nos últimos 15 min (antes, uns {}).", ritmo["last"], ritmo["prev"])))
    }

    /// Capturas e abates desde a última vez: 0 brilhante, 1 lendário, 2 abate.
    pub fn tomar_gravacoes(&mut self) -> Vec<i64> {
        self.jogo.tomar_gravacoes().iter().filter_map(Value::as_i64).collect()
    }

    /// A pessoa votou desde a última vez?
    pub fn tomar_voto(&mut self) -> bool {
        std::mem::take(&mut self.votou)
    }

    pub fn voto_disponivel(&self) -> bool {
        self.jogo.vote()
    }

    /// Há quanto tempo a página respondeu ao último exame (`probeAge`); nulo sem exame.
    pub fn idade_da_leitura(&self, agora: f64) -> Value {
        self.jogo.probe_age(agora)
    }

    /// Tipo e texto do problema confirmado.
    pub fn problema(&self) -> Option<(&str, &str)> {
        self.problema.as_ref().map(|(t, x)| (t.as_str(), x.as_str()))
    }

    /// Conexões do jogo que abriram e que fecharam, para a conferência automática.
    pub fn conexoes(&self) -> (u64, u64) {
        (self.abertas, self.fechadas)
    }

    /// O `accountState` de `monitor.js`. Sem nenhuma leitura é nulo: a tela diz que está esperando, e não zero.
    pub fn na_tela(&self, vigiando: bool, agora: f64) -> Value {
        if !self.leu {
            return Value::Null;
        }
        let entrada = self.jogo.entrada_estoque(agora).and_then(|e| para_dados(&e));
        let estoque = if entrada.is_some() { self.estoque.painel(entrada.as_ref(), agora) } else { painel_de(None) };
        let lugar = self.jogo.place();
        json!({
            "estoque": de_dados(&estoque.para_js()), "nick": self.jogo.nick(), "place": lugar, "placeName": lugar.and_then(place_name).unwrap_or(""),
            "hunt": self.jogo.hunt(), "summary": self.jogo.summary(), "vote": self.jogo.vote(), "slow": is_slow(self.jogo.pace(agora).as_ref()),
            "problem": self.problema.as_ref().map(|(_, t)| t), "stats": self.jogo.stats(), "watching": vigiando,
            // `estado.rs` completa a memória; recarregar sozinho para liberá-la é de outra etapa.
            "memory": null, "memoryLimit": null, "reload": null,
        })
    }
}

/// Um item de "Atividade recente". `conta` nula: vale para todas.
pub fn item(agora: f64, conta: Option<usize>, tipo: &str, texto: &str, silenciado: bool) -> Value {
    let mut v = json!({ "at": numero(agora), "account": conta, "type": tipo, "text": texto });
    if silenciado {
        v["silenced"] = true.into();
    }
    v
}
