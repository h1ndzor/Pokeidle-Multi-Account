//! Porta de `src/period-summary.js`: acumulado por dia civil, `period-stats.json` e envio dos
//! resumos de dias já fechados. Relógio, fuso, disco e envio entram por parâmetro.
use crate::history::{self, blank_rows, Historico, Linha, MAX_FILE_BYTES, MAX_VALUE};
use crate::js::{self, Js};
use crate::tempo::{Agora, Dia, Fuso};
use std::fmt;

const INVALIDO: &str = "Arquivo de resumo inválido.";
const INTERVALO_MAX_MS: i64 = 45_000;

/// Preferência padrão: `{ daily: false, weekly: false, hour: 22 }`.
pub fn defaults() -> Js {
    Js::obj([("daily", false.into()), ("weekly", false.into()), ("hour", 22.0.into())])
}

/// Exatamente `daily`, `weekly` e `hour` (0 a 23).
pub fn valid_pref(p: &Js) -> bool {
    let Js::Obj(campos) = p else { return false };
    let booleano = |k: &str| matches!(p.get(k), Some(Js::Bool(_)));
    campos.len() == 3
        && booleano("daily")
        && booleano("weekly")
        && p.get("hour").and_then(Js::as_num).is_some_and(|h| h.fract() == 0.0 && (0.0..24.0).contains(&h))
}

/// Os dias já fechados: ontem, ou a última semana de domingo a sábado.
pub fn period(agora: Agora, semanal: bool, hora: f64) -> Vec<String> {
    let mut fim = agora.dia.mover(if f64::from(agora.hora) < hora { -1 } else { 0 });
    if semanal {
        fim = fim.mover(-fim.semana());
    }
    let n = if semanal { 7 } else { 1 };
    (0..n).map(|i| fim.mover(i - n).chave()).collect()
}

/// `contas` segue o `slice(0, count)` do original; `None` é `undefined`.
fn cortar_contas(contas: Option<f64>) -> usize {
    let Some(c) = contas else { return 4 };
    let c = if c.is_nan() { 0.0 } else { c.trunc() };
    (if c < 0.0 { (4.0 + c).max(0.0) } else { c.min(4.0) }) as usize
}

/// Texto do resumo. Sem leitura vira "indisponível", nunca zero.
pub fn format(estado: &Historico, chaves: &[String], privado: bool, contas: Option<f64>) -> String {
    let mut linhas: [[Option<f64>; 5]; 4] = [[None, None, Some(0.0), Some(0.0), Some(0.0)]; 4];
    for dia in chaves.iter().filter_map(|k| estado.dia(k)) {
        for (soma, linha) in linhas.iter_mut().zip(dia) {
            for (s, v) in soma.iter_mut().zip(linha) {
                if let Some(v) = v {
                    *s = Some(s.unwrap_or(0.0) + *v as f64);
                }
            }
        }
    }
    let observado = chaves.iter().any(|k| estado.dia(k).is_some());
    let mostrar = |linha: &[Option<f64>; 5]| {
        ["XP", "gold", "abates", "shinies", "ligado"]
            .iter()
            .enumerate()
            .map(|(i, nome)| {
                let valor = match linha[i].filter(|_| observado) {
                    None => "indisponível".to_string(),
                    Some(v) if i == 4 => format!("{} min", js::numero((v / 60_000.0).floor())),
                    Some(v) => js::pt_br(v, 3),
                };
                format!("{nome}: {valor}")
            })
            .collect::<Vec<_>>()
            .join(" · ")
    };
    let usadas = &linhas[..cortar_contas(contas)];
    let total: [Option<f64>; 5] =
        std::array::from_fn(|j| usadas.iter().try_fold(0.0, |n, l| l[j].map(|v| n + v)));
    let primeiro = chaves.first().map_or("undefined", String::as_str);
    let ultimo = chaves.last().map_or("undefined", String::as_str);
    let mut saida =
        vec![if chaves.len() == 1 { primeiro.to_string() } else { format!("{primeiro} a {ultimo}") }];
    if !privado {
        saida.extend(usadas.iter().enumerate().map(|(i, l)| format!("Conta {} — {}", i + 1, mostrar(l))));
    }
    saida.push(format!("Total — {}", mostrar(&total)));
    saida.join("\n")
}

#[derive(Clone, Debug, PartialEq)]
pub struct ErroDisco {
    /// `ENOENT`.
    pub nao_existe: bool,
    pub mensagem: String,
}

/// As quatro operações de disco do original.
pub trait Disco {
    fn tamanho(&mut self, caminho: &str) -> Result<u64, ErroDisco>;
    fn ler(&mut self, caminho: &str) -> Result<Vec<u8>, ErroDisco>;
    /// Grava o texto; o arquivo deve nascer restrito (0600).
    fn gravar_restrito(&mut self, caminho: &str, texto: &str) -> Result<(), ErroDisco>;
    fn renomear(&mut self, de: &str, para: &str) -> Result<(), ErroDisco>;
}

#[derive(Clone, Debug, PartialEq)]
pub enum Erro {
    Disco(ErroDisco),
    /// Arquivo de resumo inválido (ou estado que o histórico recusa).
    Invalido(&'static str),
    /// Leitura de um dia mais antigo que os 90 guardados (o original lança `TypeError`).
    ForaDaRetencao,
}

impl fmt::Display for Erro {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        match self {
            Erro::Disco(e) => f.write_str(&e.mensagem),
            Erro::Invalido(m) => f.write_str(m),
            Erro::ForaDaRetencao => f.write_str("dia fora da retenção"),
        }
    }
}

impl std::error::Error for Erro {}

impl From<ErroDisco> for Erro {
    fn from(e: ErroDisco) -> Erro {
        Erro::Disco(e)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tipo {
    Diario,
    Semanal,
}

#[derive(Clone)]
struct Anterior {
    t: i64,
    fonte: u64,
    nick: Option<Js>,
    ativo: bool,
    ms: Option<Js>,
    valores: [Option<Js>; 2],
}

pub struct Store {
    arquivo: String,
    s: Historico,
    sujo: bool,
    bloqueado: bool,
    anterior: [Option<Anterior>; 4],
}

fn carregar(arquivo: &str, disco: &mut dyn Disco) -> Result<Option<(Historico, bool)>, ()> {
    let ausente = |e: ErroDisco| if e.nao_existe { Ok(None) } else { Err(()) };
    match disco.tamanho(arquivo) {
        Ok(n) if n > MAX_FILE_BYTES as u64 => return Err(()),
        Ok(_) => {}
        Err(e) => return ausente(e),
    }
    let bytes = match disco.ler(arquivo) {
        Ok(b) => b,
        Err(e) => return ausente(e),
    };
    let bruto = Js::parse(&String::from_utf8_lossy(&bytes)).map_err(|_| ())?;
    let estado = history::migrate(&bruto).map_err(|_| ())?;
    let antigo = bruto.get("version") != Some(&Js::Num(history::SCHEMA_VERSION));
    Ok(Some((estado, antigo)))
}

fn numero_valido(valor: &Option<Js>) -> Option<i64> {
    valor.as_ref().and_then(history::valid_number)
}

impl Store {
    /// Arquivo ausente começa vazio; ilegível ou inválido bloqueia e fica intocado.
    pub fn open(arquivo: &str, disco: &mut dyn Disco) -> Store {
        let (s, sujo, bloqueado) = match carregar(arquivo, disco) {
            Ok(Some((s, antigo))) => (s, antigo, false),
            Ok(None) => (Historico::default(), false, false),
            Err(()) => (Historico::default(), false, true),
        };
        Store { arquivo: arquivo.to_string(), s, sujo, bloqueado, anterior: Default::default() }
    }

    /// Temporário e rename. Falhando, o acumulado continua pendente para a próxima descarga.
    /// O texto que a leitura recusaria não é gravado, e o arquivo anterior fica como está.
    pub fn flush(&mut self, disco: &mut dyn Disco) -> Result<(), Erro> {
        if self.bloqueado || !self.sujo {
            return Ok(());
        }
        let temporario = format!("{}.tmp", self.arquivo);
        let texto = self.s.para_js().stringify();
        history::parse(&texto).map_err(Erro::Invalido)?;
        disco.gravar_restrito(&temporario, &texto)?;
        disco.renomear(&temporario, &self.arquivo)?;
        self.sujo = false;
        Ok(())
    }

    pub fn snapshot(&self) -> Result<Historico, Erro> {
        if self.bloqueado {
            return Err(Erro::Invalido(INVALIDO));
        }
        history::migrate(&self.s.para_js()).map_err(Erro::Invalido)
    }

    fn linha(&mut self, t: i64, id: usize, fuso: &dyn Fuso) -> Result<&mut Linha, Erro> {
        let chave = fuso.agora(t).dia.chave();
        if self.s.dia(&chave).is_none() {
            self.s.dias.push((chave.clone(), blank_rows()));
        }
        history::prune(&mut self.s);
        self.sujo = true;
        let dia = self.s.dias.iter_mut().find(|(k, _)| *k == chave);
        dia.map(|(_, linhas)| &mut linhas[id]).ok_or(Erro::ForaDaRetencao)
    }

    /// Evento raro: `tipo` 2 conta em abates, 0 em shinies.
    pub fn record(&mut self, id: i64, tipo: i64, t: i64, fuso: &dyn Fuso) -> Result<(), Erro> {
        if self.bloqueado || !(0..4).contains(&id) || ![0, 2].contains(&tipo) {
            return Ok(());
        }
        let linha = self.linha(t, id as usize, fuso)?;
        let j = if tipo == 2 { 2 } else { 3 };
        linha[j] = Some(MAX_VALUE.min(linha[j].unwrap_or(0) + 1));
        Ok(())
    }

    /// Leitura periódica de uma conta. `fonte` identifica a página (o `webContents`).
    #[allow(clippy::too_many_arguments)]
    pub fn sample(
        &mut self,
        id: i64,
        resultado: Option<&Js>,
        ativo: bool,
        t: i64,
        fonte: u64,
        fuso: &dyn Fuso,
    ) -> Result<(), Erro> {
        if self.bloqueado || !(0..=3).contains(&id) {
            return Ok(());
        }
        let id = id as usize;
        let atual = resultado.filter(|r| r.get("inGame").is_some_and(Js::truthy)).map(|r| {
            let sessao = r.get("session");
            let campo = |nome: &str| sessao.and_then(|s| s.get(nome)).cloned();
            Anterior {
                t,
                fonte,
                nick: r.get("nick").cloned(),
                ativo,
                ms: campo("ms"),
                valores: [campo("xpTreinador"), campo("gold")],
            }
        });
        let p = std::mem::replace(&mut self.anterior[id], atual.clone());
        let (Some(p), Some(q)) = (p, atual) else { return Ok(()) };
        // `===` do nick: objeto ou lista nunca é o mesmo entre duas leituras.
        let mesmo_nick = p.nick == q.nick && !matches!(q.nick, Some(Js::Obj(_) | Js::Arr(_)));
        if p.fonte != fonte || !mesmo_nick || t <= p.t || t - p.t > INTERVALO_MAX_MS {
            return Ok(());
        }
        let meia_noite = fuso.meia_noite(fuso.agora(t).dia);
        self.linha(t, id, fuso)?;
        if p.ativo && ativo {
            if let Some(ms) = self.linha(t, id, fuso)?[4].as_mut() {
                *ms = MAX_VALUE.min(*ms + t - p.t.max(meia_noite));
            }
            if meia_noite > p.t {
                if let Some(ms) = self.linha(p.t, id, fuso)?[4].as_mut() {
                    *ms = MAX_VALUE.min(*ms + meia_noite - p.t);
                }
            }
        }
        let relogio_ok = matches!((numero_valido(&q.ms), numero_valido(&p.ms)), (Some(q), Some(p)) if q >= p);
        if p.t < meia_noite || !relogio_ok {
            return Ok(());
        }
        let linha = self.linha(t, id, fuso)?;
        for (i, (novo, velho)) in q.valores.iter().zip(&p.valores).enumerate() {
            if let (Some(n), Some(v)) = (numero_valido(novo), numero_valido(velho)) {
                if n >= v {
                    linha[i] = Some(MAX_VALUE.min(linha[i].unwrap_or(0) + n - v));
                }
            }
        }
        Ok(())
    }

    fn marca_mut(&mut self, tipo: Tipo) -> &mut Option<String> {
        match tipo {
            Tipo::Diario => &mut self.s.diario,
            Tipo::Semanal => &mut self.s.semanal,
        }
    }

    fn marca(&self, tipo: Tipo) -> Option<&String> {
        match tipo {
            Tipo::Diario => self.s.diario.as_ref(),
            Tipo::Semanal => self.s.semanal.as_ref(),
        }
    }

    /// Último período fechado, com leitura e ainda não reservado.
    pub fn due(&self, tipo: Tipo, agora: Agora, hora: f64) -> Option<Vec<String>> {
        let semanal = tipo == Tipo::Semanal;
        let ate = period(agora, semanal, hora).pop()?;
        let marca = self.marca(tipo);
        let ultimo = self
            .s
            .dias
            .iter()
            .map(|(k, _)| k)
            .filter(|k| **k <= ate && marca.is_none_or(|m| *k > m))
            .max()?
            .clone();
        if !semanal {
            return Some(vec![ultimo]);
        }
        let dia = Dia::de_chave(&ultimo)?;
        Some(period(Agora { dia: dia.mover(7 - dia.semana()), hora: 0 }, true, 0.0))
    }

    pub fn message(&self, chaves: &[String], privado: bool, contas: Option<f64>) -> Result<String, Erro> {
        if self.bloqueado {
            return Err(Erro::Invalido(INVALIDO));
        }
        Ok(format(&self.s, chaves, privado, contas))
    }

    /// Reserva o período em disco antes do envio. Se a gravação falhar, a reserva é desfeita.
    pub fn claim(&mut self, tipo: Tipo, chaves: &[String], disco: &mut dyn Disco) -> Result<bool, Erro> {
        let Some(k) = chaves.last() else { return Ok(false) };
        let reservado = self.marca(tipo).is_some_and(|m| m >= k);
        if self.bloqueado || reservado || !chaves.iter().any(|x| self.s.dia(x).is_some()) {
            return Ok(false);
        }
        let antigo = std::mem::replace(self.marca_mut(tipo), Some(k.clone()));
        self.sujo = true;
        match self.flush(disco) {
            Ok(()) => Ok(true),
            Err(e) => {
                *self.marca_mut(tipo) = antigo;
                Err(e)
            }
        }
    }
}

/// O que o despacho consulta antes de cada tipo de resumo.
#[derive(Clone, Debug)]
pub struct ConfigResumo {
    pub agora: Agora,
    /// `config.periodSummary`.
    pub resumo: Js,
    pub privado: bool,
    pub contas: Option<f64>,
    /// `isQuiet(config.quietHours, agora)`, calculado pelo módulo de silêncio.
    pub silencio: bool,
}

pub trait ContextoResumo {
    fn pausado(&mut self) -> bool;
    fn configuracao(&mut self) -> ConfigResumo;
}

/// Uma execução do despacho em andamento.
pub struct Rodada {
    teste: bool,
    proximo: usize,
}

/// Garante uma execução por vez. O envio é de quem chama (pode ser assíncrono):
/// `iniciar`, depois `proxima` até `None`, enviando cada texto, e sempre `encerrar`.
#[derive(Debug, Default)]
pub struct Despachante {
    ocupado: bool,
}

impl Despachante {
    pub fn iniciar(&mut self, teste: bool, pausado: bool) -> Option<Rodada> {
        if self.ocupado || pausado {
            return None;
        }
        self.ocupado = true;
        Some(Rodada { teste, proximo: 0 })
    }

    /// Próximo texto a enviar. O período é reservado antes (como no original).
    pub fn proxima(
        &mut self,
        rodada: &mut Rodada,
        store: &mut Store,
        disco: &mut dyn Disco,
        contexto: &mut dyn ContextoResumo,
    ) -> Result<Option<String>, Erro> {
        let tipos: &[Option<(Tipo, &str)>] =
            if rodada.teste { &[None] } else { &[Some((Tipo::Diario, "daily")), Some((Tipo::Semanal, "weekly"))] };
        while let Some(&tipo) = tipos.get(rodada.proximo) {
            rodada.proximo += 1;
            let c = contexto.configuracao();
            let ligado = |nome: &str| c.resumo.get(nome).is_some_and(Js::truthy);
            if contexto.pausado() || tipo.is_some_and(|(_, nome)| !ligado(nome) || c.silencio) {
                continue;
            }
            let chaves = match tipo {
                None => Some(vec![c.agora.dia.chave()]),
                Some((t, _)) => {
                    let hora = c.resumo.get("hour").and_then(Js::as_num).unwrap_or(f64::NAN);
                    store.due(t, c.agora, hora)
                }
            };
            let Some(chaves) = chaves else { continue };
            if let Some((t, _)) = tipo {
                if !store.claim(t, &chaves, disco)? {
                    continue;
                }
            }
            return store.message(&chaves, c.privado, c.contas).map(Some);
        }
        Ok(None)
    }

    pub fn encerrar(&mut self, _rodada: Rodada) {
        self.ocupado = false;
    }

    /// Atalho para envio síncrono. Uma falha de envio interrompe os tipos seguintes.
    pub fn executar<E: From<Erro>>(
        &mut self,
        teste: bool,
        store: &mut Store,
        disco: &mut dyn Disco,
        contexto: &mut dyn ContextoResumo,
        mut enviar: impl FnMut(String) -> Result<(), E>,
    ) -> Result<(), E> {
        let pausado = contexto.pausado();
        let Some(mut rodada) = self.iniciar(teste, pausado) else { return Ok(()) };
        let resultado = loop {
            match self.proxima(&mut rodada, store, disco, contexto) {
                Ok(Some(texto)) => {
                    if let Err(e) = enviar(texto) {
                        break Err(e);
                    }
                }
                Ok(None) => break Ok(()),
                Err(e) => break Err(e.into()),
            }
        };
        self.encerrar(rodada);
        resultado
    }
}
