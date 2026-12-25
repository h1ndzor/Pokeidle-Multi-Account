//! Porta de `src/hunt-executor.js`: reserva única de navegação, limpeza do endereço, confirmação de
//! chegada e vigia de XP.
//!
//! A reserva global cobre navegação e confirmação. A vigilância de XP é passiva e independente por
//! conta. A proteção de recarga fica presa à própria página, mesmo depois de pausar ou desligar,
//! até o endereço ficar seguro.

use crate::js::{campo, numero, refere, safe_integer, sim, texto, verdade};
use crate::mundo::{Alarme, Falha, Mundo, Roteiro};
use hunt::auto_hunt::{decide, FRESH};
use regras::{jsurl, url_policy};
use serde_json::{json, Value};
use std::collections::HashMap;

const PRAZO_CHEGADA: i64 = 60_000;
const PRAZO_XP: i64 = 300_000;

fn do_jogo(url: &str) -> Option<String> {
    if !url_policy::game_url(&Value::String(url.to_string())) {
        return None;
    }
    jsurl::parse(url).ok().map(|u| jsurl::origin(&u))
}

/// `validPage`: página viva, no jogo e na mesma origem do endereço configurado.
pub fn pagina_valida(m: &dyn Mundo, wc: Option<&str>, base: Option<&str>) -> bool {
    let (Some(wc), Some(base)) = (wc, base) else { return false };
    let Some(url) = m.pagina(wc).and_then(|p| p.url) else { return false };
    match (do_jogo(base), do_jogo(&url)) {
        (Some(a), Some(b)) => a == b,
        _ => false,
    }
}

/// `new URL(url).searchParams.has('hunt')`.
pub fn tem_hunt(url: &str) -> bool {
    let limpo: String = url.chars().filter(|c| !matches!(c, '\t' | '\n' | '\r')).collect();
    let sem_ancora = limpo.split('#').next().unwrap_or("");
    let Some((_, consulta)) = sem_ancora.split_once('?') else { return false };
    consulta.split('&').any(|par| {
        let nome = par.split('=').next().unwrap_or("").as_bytes();
        let mut lido = Vec::with_capacity(nome.len());
        let mut i = 0;
        while i < nome.len() {
            let hexa = |j: usize| nome.get(j).and_then(|b| (*b as char).to_digit(16));
            match (nome[i], hexa(i + 1), hexa(i + 2)) {
                (b'%', Some(a), Some(b)) => {
                    lido.push((a * 16 + b) as u8);
                    i += 2;
                }
                (b'+', ..) => lido.push(b' '),
                (b, ..) => lido.push(b),
            }
            i += 1;
        }
        lido == b"hunt"
    })
}

/// Pedido de troca feito pelo motor (`request` do JS).
pub trait Pedido {
    fn destino(&self) -> &str;
    /// Confere de novo, com a amostra deste instante, se a troca ainda vale.
    fn valido(&mut self, amostra: &Value, agora: i64) -> bool;
    /// A navegação foi aceita: carimba o intervalo e grava.
    fn aceito(&mut self, m: &mut dyn Mundo, agora: i64) -> Result<(), Falha>;
}

#[derive(Clone, Debug, PartialEq)]
pub struct Situacao {
    pub ligado: Value,
    pub pausado: bool,
    pub motivo: String,
}

#[derive(Clone, Copy, PartialEq)]
enum Etapa {
    Marcar,
    Limpar,
}

#[derive(Clone)]
struct Limpeza {
    pedido: u64,
    etapa: Etapa,
    quadro: String,
    href: String,
}

/// Uma tentativa de navegação (o token `t` do JS).
#[derive(Clone)]
struct Ficha {
    id: usize,
    troca: bool,
    wc: String,
    base: String,
    url: String,
    slug: String,
    conexao: Option<String>,
    inicio: i64,
    prazo: i64,
    carimbo: String,
    documento: Option<String>,
    carregada: bool,
    limpa: bool,
    limpando: Option<Limpeza>,
    recuperando: bool,
    aceita: bool,
    chegou: bool,
    confirmada: bool,
    conexao_confirmada: Option<String>,
    xp: f64,
    lido_em: f64,
}

struct Conta {
    memoria: Value,
    ficha: Option<u64>,
    motivo: String,
    pausa: Option<String>,
}

#[derive(Default)]
pub struct Executor {
    contas: HashMap<usize, Conta>,
    fichas: HashMap<u64, Ficha>,
    /// Página → ficha que ainda protege o endereço dela.
    armadas: HashMap<String, u64>,
    dono: Option<u64>,
    seq: u64,
}

impl Executor {
    pub fn novo() -> Self {
        Self::default()
    }

    fn proximo(&mut self) -> u64 {
        self.seq += 1;
        self.seq
    }

    /// Conta com a reserva de navegação.
    pub fn dono(&self) -> Option<usize> {
        self.dono.and_then(|f| self.fichas.get(&f)).map(|f| f.id)
    }

    /// `busy()`: alguma conta navegando ou esperando confirmação de chegada.
    pub fn ocupado(&self) -> bool {
        self.dono.is_some()
    }

    /// `busy(id)`.
    pub fn ocupada(&self, id: usize) -> bool {
        self.dono() == Some(id)
    }

    /// `available(id)`: sem reserva global, sem tentativa em curso e sem falha pendente.
    pub fn disponivel(&self, id: usize) -> bool {
        !self.ocupado()
            && self.contas.get(&id).map_or(true, |c| c.ficha.is_none() && !sim(&c.memoria, "failed"))
    }

    pub fn motivo_pausa(&self, id: usize) -> Option<&str> {
        self.contas.get(&id).and_then(|c| c.pausa.as_deref())
    }

    fn atual(&self, f: u64) -> bool {
        self.fichas.get(&f).is_some_and(|t| self.contas.get(&t.id).is_some_and(|c| c.ficha == Some(f)))
    }

    fn armada(&self, f: u64) -> bool {
        self.fichas.get(&f).is_some_and(|t| self.armadas.get(&t.wc) == Some(&f))
    }

    /// Esquece fichas que não estão em curso nem protegem mais nenhuma página.
    fn varrer(&mut self) {
        let mortas: Vec<u64> =
            self.fichas.keys().copied().filter(|f| !self.atual(*f) && !self.armada(*f)).collect();
        for f in mortas {
            self.fichas.remove(&f);
        }
    }

    fn pausar(&mut self, m: &mut dyn Mundo, id: usize, motivo: Option<&str>) {
        let Some(c) = self.contas.get_mut(&id) else { return };
        if c.pausa.as_deref() == motivo {
            return;
        }
        c.pausa = motivo.map(str::to_string);
        if let Some(motivo) = motivo {
            m.pausou(id, motivo);
        }
    }

    fn encerrar(&mut self, m: &mut dyn Mundo, f: u64, falhou: bool, motivo: &str) {
        if !self.atual(f) {
            return;
        }
        let id = self.fichas[&f].id;
        if self.dono == Some(f) {
            self.dono = None;
        }
        if let Some(c) = self.contas.get_mut(&id) {
            c.ficha = None;
            c.memoria["failed"] = falhou.into();
            c.memoria["used"] = falhou.into();
            c.motivo = motivo.to_string();
        }
        if falhou {
            self.pausar(m, id, Some(motivo));
        }
        m.anotar(id, motivo);
    }

    fn falhar(&mut self, m: &mut dyn Mundo, f: u64, motivo: &str) {
        self.encerrar(m, f, true, &format!("{motivo} Confira e desligue/ligue a opção."));
    }

    /// `same(t)`: a conta ainda usa a mesma página, viva e no jogo.
    fn mesma(&self, m: &mut dyn Mundo, f: u64) -> Result<bool, Falha> {
        let Some(t) = self.fichas.get(&f) else { return Ok(false) };
        if m.pagina(&t.wc).is_none() {
            return Ok(false);
        }
        let x = m.ler(t.id, self.dono())?;
        Ok(refere(&x, "wc").as_deref() == Some(t.wc.as_str()) && pagina_valida(m, Some(&t.wc), Some(&t.base)))
    }

    /// Condições para seguir com a limpeza no mesmo documento e quadro.
    fn limpavel(&self, m: &mut dyn Mundo, f: u64, quadro: &str) -> Result<bool, Falha> {
        if !self.armada(f) || !self.mesma(m, f)? {
            return Ok(false);
        }
        let t = &self.fichas[&f];
        match m.pagina(&t.wc) {
            Some(p) if !p.carregando && p.quadro == quadro => {}
            _ => return Ok(false),
        }
        Ok(refere(&m.ler(t.id, self.dono())?, "document") == t.documento)
    }

    fn limpar(&mut self, m: &mut dyn Mundo, f: u64) {
        let Some(t) = self.fichas.get(&f) else { return };
        if t.documento.is_none() || !self.armada(f) || t.limpando.is_some() {
            return;
        }
        // Sem leitura confiável antes de começar: não mexe na página.
        if !self.mesma(m, f).unwrap_or(false) {
            return;
        }
        let Some(p) = m.pagina(&t.wc) else { return };
        if p.carregando {
            return;
        }
        let (quadro, href) = (p.quadro, p.url.unwrap_or_default());
        match self.limpavel(m, f, &quadro) {
            Ok(true) => {}
            Ok(false) => return,
            Err(Falha) => return self.falhar(m, f, "Falha na limpeza."),
        }
        if !tem_hunt(&href) {
            return self.concluir_limpeza(m, f, &quadro);
        }
        if href != self.fichas[&f].url {
            return self.falhar(m, f, "Endereço inesperado.");
        }
        // Marcar o próprio documento isolado: um sucessor com o mesmo endereço não recebe a limpeza
        // se trocar entre a validação e o script.
        let carimbo = self.fichas[&f].carimbo.clone();
        self.pedir_limpeza(m, f, Etapa::Marcar, quadro, href, Roteiro::Marcar { carimbo });
    }

    fn pedir_limpeza(&mut self, m: &mut dyn Mundo, f: u64, etapa: Etapa, quadro: String, href: String, roteiro: Roteiro) {
        let pedido = self.proximo();
        let Some(t) = self.fichas.get_mut(&f) else { return };
        t.limpando = Some(Limpeza { pedido, etapa, quadro, href });
        let wc = t.wc.clone();
        if m.executar(&wc, roteiro, pedido).is_err() {
            self.fichas.get_mut(&f).unwrap().limpando = None;
            self.falhar(m, f, "Falha na limpeza.");
        }
    }

    fn concluir_limpeza(&mut self, m: &mut dyn Mundo, f: u64, quadro: &str) {
        match self.limpavel(m, f, quadro) {
            Err(Falha) => return self.falhar(m, f, "Falha na limpeza."),
            Ok(valida) => {
                let url = self.fichas.get(&f).and_then(|t| m.pagina(&t.wc)).and_then(|p| p.url);
                if !valida || url.map_or(true, |u| tem_hunt(&u)) {
                    return self.falhar(m, f, "Limpeza não confirmada.");
                }
            }
        }
        let t = self.fichas.get_mut(&f).unwrap();
        t.limpa = true;
        let wc = t.wc.clone();
        self.armadas.remove(&wc);
    }

    /// Resposta de `Marcar`/`Limpar`. Pedido desconhecido ou repetido é ignorado.
    pub fn script_respondeu(&mut self, m: &mut dyn Mundo, pedido: u64, resposta: Result<Value, Falha>) {
        let Some(f) = self
            .fichas
            .iter()
            .find(|(_, t)| t.limpando.as_ref().is_some_and(|l| l.pedido == pedido))
            .map(|(f, _)| *f)
        else {
            return;
        };
        let l = self.fichas.get_mut(&f).unwrap().limpando.take().unwrap();
        let Ok(valor) = resposta else {
            self.falhar(m, f, "Falha na limpeza.");
            return self.varrer();
        };
        match l.etapa {
            Etapa::Marcar => match self.limpavel(m, f, &l.quadro) {
                Err(Falha) => self.falhar(m, f, "Falha na limpeza."),
                Ok(valida) => {
                    let t = &self.fichas[&f];
                    if valida && m.pagina(&t.wc).and_then(|p| p.url).as_deref() == Some(l.href.as_str()) {
                        let roteiro = Roteiro::Limpar { carimbo: t.carimbo.clone(), href: l.href.clone() };
                        self.pedir_limpeza(m, f, Etapa::Limpar, l.quadro, l.href, roteiro);
                    }
                }
            },
            // Só `true` confirma; o script nunca responde outro valor verdadeiro.
            Etapa::Limpar if valor != Value::Bool(true) => self.falhar(m, f, "Limpeza não confirmada."),
            Etapa::Limpar => self.concluir_limpeza(m, f, &l.quadro),
        }
        self.varrer();
    }

    /// `settled(t, ok)`. Com a leitura falhando, para aqui: sem limpeza não há confirmação, e o
    /// prazo de 60 s encerra a tentativa.
    fn assentar(&mut self, m: &mut dyn Mundo, f: u64, ok: bool) -> Result<(), Falha> {
        let Some(t) = self.fichas.get_mut(&f) else { return Ok(()) };
        t.carregada = ok;
        let wc = t.wc.clone();
        if !ok {
            self.falhar(m, f, "Falha ao navegar.");
        }
        if m.pagina(&wc).is_some() && self.armada(f) {
            if self.mesma(m, f)? {
                self.limpar(m, f);
            } else {
                self.falhar(m, f, "Origem inesperada.");
            }
        }
        Ok(())
    }

    /// O `loadURL` terminou (não é confirmação de chegada).
    pub fn navegacao_terminou(&mut self, m: &mut dyn Mundo, navegacao: u64, ok: bool) {
        let _ = self.assentar(m, navegacao, ok);
        self.varrer();
    }

    /// `did-navigate`: a página recebeu um documento novo.
    pub fn documento_trocado(&mut self, m: &mut dyn Mundo, wc: &str, documento: &str) {
        let Some(&f) = self.armadas.get(wc) else { return };
        let t = self.fichas.get_mut(&f).unwrap();
        if t.recuperando && m.pagina(wc).and_then(|p| p.url).as_deref() == Some(t.base.as_str()) {
            self.armadas.remove(wc);
        } else if t.documento.is_some() {
            self.falhar(m, f, "Documento substituído.");
        } else {
            t.documento = Some(documento.to_string());
        }
        self.varrer();
    }

    /// Recarga pedida pela pessoa ou pelo app. Devolve o endereço seguro a carregar no lugar de
    /// `reload()` enquanto o endereço ainda pode conter `?hunt=`; `None` = recarga comum.
    pub fn recarregar(&mut self, m: &mut dyn Mundo, id: usize, wc: &str) -> Option<String> {
        let f = *self.armadas.get(wc)?;
        self.fichas.get_mut(&f)?.recuperando = true;
        self.falhar(m, f, "Recarga durante o retorno.");
        if let Some(c) = self.contas.get_mut(&id) {
            c.memoria["failed"] = true.into();
            c.motivo = "Recarga protegida. Confira e desligue/ligue a opção.".into();
        }
        Some(self.fichas[&f].base.clone())
    }

    /// `did-stop-loading`.
    pub fn parou_de_carregar(&mut self, m: &mut dyn Mundo, wc: &str) {
        let Some(&f) = self.armadas.get(wc) else { return };
        if self.fichas[&f].carregada || !self.atual(f) {
            self.limpar(m, f);
        }
        self.varrer();
    }

    /// `check(t, x, at)`.
    fn conferir(&mut self, m: &mut dyn Mundo, f: u64, x: &Value, em: i64) -> Result<(), Falha> {
        let t = self.fichas[&f].clone();
        let algum = |chaves: &[&str]| chaves.iter().any(|k| sim(x, k));
        if t.troca
            && (!sim(x, "switchEnabled")
                || algum(&["tower", "arena", "safari", "mystic", "home", "modal", "problem"]))
        {
            self.falhar(m, f, "Troca interrompida.");
            return Ok(());
        }
        if !sim(x, "enabled")
            || !sim(x, "active")
            || !sim(x, "inSchedule")
            || algum(&["suspended", "locked", "manual", "expanded", "towerPending", "busy"])
            || refere(x, "wc").as_deref() != Some(t.wc.as_str())
            || m.pagina(&t.wc).is_none()
        {
            self.falhar(m, f, "Retorno interrompido.");
            return Ok(());
        }
        if em < t.inicio || em >= t.prazo {
            self.falhar(m, f, if t.confirmada { "XP não aumentou em cinco minutos." } else { "Retorno não confirmado em 60 s." });
            if !t.confirmada {
                self.limpar(m, f);
            }
            return Ok(());
        }
        let conexao = refere(x, "connection");
        let (inicio, em_f) = (t.inicio as f64, em as f64);
        let quadro_em = numero(x, "frameAt");
        let na_hunt = texto(x, "place") == Some("hunt");
        if conexao != t.conexao
            && quadro_em.is_some_and(|q| q > inicio)
            && campo(x, "welcomed") != &Value::Bool(false)
        {
            if na_hunt && texto(x, "slug") != Some(t.slug.as_str()) {
                self.falhar(m, f, "Hunt diferente da solicitada.");
                return Ok(());
            }
            if na_hunt {
                self.fichas.get_mut(&f).unwrap().chegou = true;
            } else if t.chegou {
                self.falhar(m, f, "Saiu da hunt após o retorno.");
                return Ok(());
            }
        }
        if !t.carregada {
            return Ok(());
        }
        if !self.mesma(m, f)?
            || t.documento != refere(x, "document")
            || m.pagina(&t.wc).map_or(true, |p| p.carregando)
        {
            self.falhar(m, f, "Documento substituído.");
            return Ok(());
        }
        let (Some(quadro_em), Some(lido_em)) = (quadro_em, numero(x, "readAt")) else { return Ok(()) };
        if conexao.is_none()
            || conexao == t.conexao
            || !sim(x, "online")
            || quadro_em <= inicio
            || quadro_em > em_f
            || lido_em > em_f
        {
            return Ok(());
        }
        if t.confirmada && conexao != t.conexao_confirmada {
            self.falhar(m, f, "Conexão substituída.");
            return Ok(());
        }
        let xp = Some(campo(x, "xp")).filter(|v| safe_integer(v)).and_then(Value::as_f64);
        let Some(xp) = xp.filter(|v| *v >= 0.0) else { return Ok(()) };
        if t.documento.is_none()
            || !t.limpa
            || !na_hunt
            || lido_em <= inicio
            || em_f - lido_em >= FRESH
            || em_f - quadro_em >= FRESH
        {
            return Ok(());
        }
        if !t.confirmada {
            let t = self.fichas.get_mut(&f).unwrap();
            t.confirmada = true;
            t.conexao_confirmada = conexao;
            t.xp = xp;
            t.lido_em = lido_em;
            t.prazo = em + PRAZO_XP;
            let (id, troca) = (t.id, t.troca);
            self.dono = None;
            self.vigiar(m, f);
            m.anotar(id, if troca { "Troca confirmada. Aguardando XP." } else { "Volta à hunt confirmada. Aguardando XP." });
        } else if lido_em > t.lido_em && xp > t.xp {
            self.encerrar(m, f, false, "XP voltou a subir.");
        }
        Ok(())
    }

    fn vigiar(&self, m: &mut dyn Mundo, f: u64) {
        let prazo = self.fichas[&f].prazo;
        let espera = (prazo - m.agora()).max(1);
        m.agendar(espera, Alarme::Vigia { ficha: f, prazo });
    }

    /// Alarme `Vigia` venceu.
    pub fn vigia_venceu(&mut self, m: &mut dyn Mundo, ficha: u64, prazo: i64) {
        if !self.atual(ficha) || self.fichas[&ficha].prazo != prazo {
            return;
        }
        let id = self.fichas[&ficha].id;
        let feito = m.ler(id, self.dono()).and_then(|x| {
            let em = m.agora();
            self.conferir(m, ficha, &x, em)
        });
        if feito.is_err() {
            self.falhar(m, ficha, "Falha no temporizador de confirmação.");
        }
        self.varrer();
    }

    fn situacao(&mut self, m: &mut dyn Mundo, id: usize, x: &Value, pausado: bool, motivo: &str) -> Situacao {
        self.pausar(m, id, pausado.then_some(motivo));
        Situacao { ligado: campo(x, "enabled").clone(), pausado, motivo: motivo.to_string() }
    }

    /// `evaluate(sample, reservation)`.
    #[allow(clippy::too_many_arguments)]
    fn avaliar(
        &self,
        m: &dyn Mundo,
        amostra: &Value,
        manual: bool,
        memoria: &Value,
        pedido: &mut Option<&mut dyn Pedido>,
        reserva: Option<u64>,
    ) -> Result<Value, Falha> {
        let agora = m.agora();
        let troca = sim(amostra, "switchEnabled")
            && pedido.as_mut().is_some_and(|p| p.valido(amostra, agora));
        let ocupada = sim(amostra, "busy")
            || (self.dono.is_some() && self.dono != reserva)
            || refere(amostra, "wc").is_some_and(|wc| self.armadas.contains_key(&wc));
        let mut s = if amostra.is_object() { amostra.clone() } else { json!({}) };
        s["manual"] = manual.into();
        s["memory"] = memoria.clone();
        s["switchEnabled"] = troca.into();
        s["busy"] = ocupada.into();
        s["shortcut"] = true.into();
        let destino = pedido.as_ref().map(|p| Value::String(p.destino().to_string()));
        Ok(decide(&s, agora as f64, destino.as_ref())?)
    }

    /// `observe(id, manual, request)`: confere a tentativa em curso e, se couber, navega.
    pub fn observar(
        &mut self,
        m: &mut dyn Mundo,
        id: usize,
        manual: bool,
        pedido: Option<&mut dyn Pedido>,
    ) -> Result<Situacao, Falha> {
        let r = self.observar_dentro(m, id, manual, pedido);
        self.varrer();
        r
    }

    fn observar_dentro(
        &mut self,
        m: &mut dyn Mundo,
        id: usize,
        manual: bool,
        mut pedido: Option<&mut dyn Pedido>,
    ) -> Result<Situacao, Falha> {
        let x = m.ler(id, self.dono())?;
        let em = m.agora();
        self.contas.entry(id).or_insert_with(|| {
            let feitas = campo(&x, "attempts");
            let feitas = if verdade(feitas) { feitas.clone() } else { json!([]) };
            Conta { memoria: json!({ "attempts": feitas }), ficha: None, motivo: String::new(), pausa: None }
        });
        if let Some(f) = self.contas[&id].ficha {
            let mut y = x.clone();
            y["manual"] = manual.into();
            self.conferir(m, f, &y, em)?;
            if let Some(f) = self.contas[&id].ficha {
                let motivo = if self.fichas[&f].confirmada { "Aguardando XP" } else { "Confirmando retorno" };
                return Ok(self.situacao(m, id, &x, false, motivo));
            }
        }
        if pedido.as_ref().is_some_and(|p| p.destino().is_empty()) {
            return Ok(self.situacao(m, id, &x, false, "Pedido inválido"));
        }
        let memoria = self.contas[&id].memoria.clone();
        let d = self.avaliar(m, &x, manual, &memoria, &mut pedido, None)?;
        if texto(&d, "action") != Some("agir") {
            let pausar = texto(&d, "action") == Some("pausar");
            let c = self.contas.get_mut(&id).unwrap();
            c.memoria = campo(&d, "memory").clone();
            let motivo = if sim(&c.memoria, "failed") { c.motivo.clone() } else { texto(&d, "reason").unwrap_or("").to_string() };
            return Ok(self.situacao(m, id, &x, pausar, &motivo));
        }
        let nova = m.ler(id, self.dono())?;
        let d = self.avaliar(m, &nova, manual, &memoria, &mut pedido, None)?;
        if texto(&d, "action") != Some("agir") || !inalterada(m, &x, &nova) {
            if let Some(o) = self.contas.get_mut(&id).and_then(|c| c.memoria.as_object_mut()) {
                o.remove("since");
            }
            return Ok(self.situacao(m, id, &x, false, "Retorno cancelado na conferência."));
        }
        // `inalterada` garantiu página e base válidas.
        let (Some(wc), Some(origem), Some(slug)) =
            (refere(&x, "wc"), texto(&x, "base").and_then(do_jogo), texto(&d, "slug"))
        else {
            return Err(Falha);
        };
        let base = origem + "/";
        let carimbo = m.carimbo()?;
        let f = self.proximo();
        self.fichas.insert(f, Ficha {
            id,
            troca: pedido.is_some(),
            url: format!("{base}?hunt={slug}"),
            slug: slug.to_string(),
            wc,
            base,
            conexao: refere(&x, "connection"),
            inicio: em,
            prazo: em + PRAZO_CHEGADA,
            carimbo,
            documento: None,
            carregada: false,
            limpa: false,
            limpando: None,
            recuperando: false,
            aceita: false,
            chegou: false,
            confirmada: false,
            conexao_confirmada: None,
            xp: 0.0,
            lido_em: 0.0,
        });
        let c = self.contas.get_mut(&id).unwrap();
        c.memoria = campo(&d, "memory").clone();
        c.ficha = Some(f);
        self.dono = Some(f);
        match self.partir(m, f, &x, manual, &memoria, &mut pedido) {
            Ok(true) => {}
            Ok(false) => {
                self.falhar(m, f, "Retorno cancelado após a reserva.");
                let motivo = self.contas[&id].motivo.clone();
                return Ok(self.situacao(m, id, &x, true, &motivo));
            }
            Err(Falha) if self.armada(f) && self.fichas[&f].aceita && pedido.is_some() => {
                self.falhar(m, f, "Falha ao salvar a troca.");
            }
            Err(Falha) => self.assentar(m, f, false)?,
        }
        let c = &self.contas[&id];
        let falhou = sim(&c.memoria, "failed");
        let motivo = if falhou { c.motivo.clone() } else { "Confirmando retorno".to_string() };
        Ok(self.situacao(m, id, &x, falhou, &motivo))
    }

    /// Da reserva ao `loadURL`. `Ok(false)` = apareceu um veto depois de gravar.
    fn partir(
        &mut self,
        m: &mut dyn Mundo,
        f: u64,
        x: &Value,
        manual: bool,
        memoria: &Value,
        pedido: &mut Option<&mut dyn Pedido>,
    ) -> Result<bool, Falha> {
        let id = self.fichas[&f].id;
        m.gravar_tentativas(id, campo(&self.contas[&id].memoria, "attempts"))?;
        // A gravação pode demorar até cruzar a agenda ou a validade da amostra. Não devolver a
        // tentativa consumida se um veto aparecer.
        let fim = m.ler(id, self.dono())?;
        if !self.atual(f)
            || !inalterada(m, x, &fim)
            || texto(&self.avaliar(m, &fim, manual, memoria, pedido, Some(f))?, "action") != Some("agir")
        {
            return Ok(false);
        }
        let (wc, url) = (self.fichas[&f].wc.clone(), self.fichas[&f].url.clone());
        self.armadas.insert(wc.clone(), f);
        self.vigiar(m, f);
        m.navegar(&wc, &url, f)?;
        // O loadURL aceitou o pedido (não é confirmação de chegada).
        self.fichas.get_mut(&f).unwrap().aceita = true;
        let agora = m.agora();
        if let Some(p) = pedido.as_mut() {
            p.aceito(m, agora)?;
        }
        m.anotar(id, if pedido.is_some() { "Troca de hunt solicitada." } else { "Retorno à última hunt solicitado." });
        Ok(true)
    }
}

/// `unchanged(sample)`: mesma página, documento, conexão e hunt, sem carregar e sem `?hunt=`.
fn inalterada(m: &dyn Mundo, x: &Value, y: &Value) -> bool {
    if ["base", "wc", "document", "connection", "slug"].iter().any(|k| campo(x, k) != campo(y, k)) {
        return false;
    }
    let wc = refere(x, "wc");
    if !pagina_valida(m, wc.as_deref(), texto(x, "base")) {
        return false;
    }
    match wc.and_then(|wc| m.pagina(&wc)) {
        Some(p) => !p.carregando && p.url.is_some_and(|u| !tem_hunt(&u)),
        None => false,
    }
}
