//! Porta de `src/estoque-monitor.js`: leitores confirmados, painel (só com dado fresco e igual
//! ao lido) e o resumo de 6 h.
use crate::estoque::{
    calcular, registrar_confirmado, Aviso, Chave, Estado, Leitor, Leitores, Relatorio, GRUPOS, JANELA_LONGA_MS,
};
use crate::js::{self, Js};
use std::collections::HashSet;

const MAX_QTD: f64 = 1e12;
pub const RESUMO_MAX: usize = 300;
pub const RESUMO_RETRY_MS: f64 = 10.0 * 60_000.0;
pub const RESUMO_FUTURO_MAX_MS: f64 = 3_600_000.0;

fn inteiro_ate(v: &Js, max: f64) -> Option<f64> {
    v.as_num().filter(|n| js::inteiro_seguro(*n) && *n >= 0.0 && *n <= max)
}

fn leitor_confirmado(campo_ids: &'static str, campo_ativo: &'static str) -> Leitor {
    Box::new(move |lista, automation| ler_confirmado(lista, automation, campo_ids, campo_ativo).unwrap_or_default())
}

fn ler_confirmado(lista: &Js, automation: &Js, campo_ids: &str, campo_ativo: &str) -> Option<Js> {
    if !matches!(lista, Js::Obj(_)) || !matches!(automation, Js::Obj(_)) {
        return None;
    }
    let ativo = automation.get(campo_ativo)?.as_bool()?;
    let Js::Arr(ids) = automation.get(campo_ids)? else { return None };
    if ids.is_empty() {
        return None;
    }
    let mut vistos = HashSet::new();
    let mut itens = Vec::new();
    for bruto in ids {
        let id = js::numero(inteiro_ate(bruto, 1e12)?);
        if !vistos.insert(id.clone()) {
            continue;
        }
        let qtd = inteiro_ate(lista.get(&id)?, MAX_QTD)?; // ausência não é zero
        itens.push(Js::obj([("id", id.into()), ("qtd", qtd.into())]));
    }
    Some(Js::obj([("ativo", ativo.into()), ("itens", Js::Arr(itens))]))
}

/// Só poções e revives têm interruptor confirmado; bolas fica indisponível.
pub fn leitores_confirmados() -> Leitores {
    Leitores([
        None,
        Some(leitor_confirmado("potionIds", "autoPotion")),
        Some(leitor_confirmado("reviveIds", "autoRevive")),
    ])
}

fn campos_do_grupo(chave: Chave) -> [&'static str; 2] {
    [if chave == Chave::Bolas { "balls" } else { "items" }, "automation"]
}

/// Versão dos campos que alimentam o grupo (o `JSON.stringify` do original).
fn carimbo(chave: Chave, entrada: &Js) -> String {
    Js::Arr(campos_do_grupo(chave).map(|c| entrada.get(c).cloned().unwrap_or_default()).to_vec()).stringify()
}

#[derive(Clone, Debug, PartialEq)]
pub struct PainelGrupo {
    pub disponivel: bool,
    pub ativo: Option<bool>,
    pub duracao_ms: Option<f64>,
    pub duracao_texto: String,
    pub aviso: Option<Aviso>,
}

impl Default for PainelGrupo {
    fn default() -> Self {
        PainelGrupo { disponivel: false, ativo: None, duracao_ms: None, duracao_texto: "indisponível".into(), aviso: None }
    }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Painel {
    pub grupos: [PainelGrupo; 3],
    pub alerta: bool,
}

impl Painel {
    fn novo(grupos: [PainelGrupo; 3]) -> Painel {
        let alerta = grupos.iter().any(|g| g.aviso.is_some());
        Painel { grupos, alerta }
    }

    pub fn para_js(&self) -> Js {
        let grupo = |g: &PainelGrupo| {
            Js::obj([
                ("disponivel", g.disponivel.into()),
                ("ativo", g.ativo.into()),
                ("duracaoMs", g.duracao_ms.into()),
                ("duracaoTexto", g.duracao_texto.as_str().into()),
                ("aviso", g.aviso.map(Aviso::nome).into()),
            ])
        };
        let grupos = GRUPOS.iter().map(|&c| (c.nome().to_string(), grupo(&self.grupos[c as usize]))).collect();
        Js::obj([("grupos", Js::Obj(grupos)), ("alerta", self.alerta.into())])
    }
}

pub fn painel_de(relatorio: Option<&Relatorio>) -> Painel {
    Painel::novo(GRUPOS.map(|c| {
        match relatorio.map(|r| &r.grupos[c as usize]).filter(|g| !g.itens.is_empty()) {
            Some(g) => PainelGrupo {
                disponivel: true,
                ativo: Some(g.ativo),
                duracao_ms: g.duracao_ms,
                duracao_texto: g.duracao_texto.clone(),
                aviso: g.aviso,
            },
            None => PainelGrupo::default(),
        }
    }))
}

pub fn texto_resumo(painel: &Painel) -> String {
    let partes: Vec<String> = GRUPOS
        .iter()
        .filter(|&&c| painel.grupos[c as usize].disponivel)
        .map(|&c| {
            let g = &painel.grupos[c as usize];
            let zerado = g.duracao_ms == Some(0.0) || g.aviso == Some(Aviso::Zerado);
            format!("{}: {}", c.rotulo(), if zerado { "zerado" } else { &g.duracao_texto })
        })
        .collect();
    js::cortar(&format!("Estoque — {}", partes.join("; ")), RESUMO_MAX)
}

/// Contrato do resumo de uma conta, montado por quem chama a cada leitura.
pub trait Resumo {
    /// `ligado === true` no original.
    fn ligado(&self) -> bool;
    /// Último envio confirmado; `None` se não houver um número.
    fn ultimo(&self) -> Option<f64>;
    fn pendente_em(&self) -> Option<f64>;
    fn em_voo(&self) -> bool;
    /// `Err` = a consulta falhou: vale como destino indisponível.
    fn destino_ok(&self) -> Result<bool, ()>;
    /// `Err` = a consulta falhou: vale como silenciado.
    fn silenciado(&self) -> Result<bool, ()>;
    /// Grava a pendência e devolve o token; `None` = não tentar.
    fn marcar_tentativa(&mut self, ts: f64) -> Option<u64>;
}

fn horario(valor: Option<f64>, agora: f64) -> Option<f64> {
    valor.filter(|v| js::inteiro_seguro(*v) && *v > 0.0 && *v <= agora + RESUMO_FUTURO_MAX_MS)
}

/// Estado de uma conta. Na entrada, `None` é `null`/ausente.
///
/// `sessao` é um identificador opaco, comparado por valor: o original usa um `Symbol()` novo por
/// conexão, então quem monta a entrada em Rust precisa dar um valor único (um contador).
pub struct Estoque {
    leitores: Leitores,
    sessao: Option<Js>,
    estado: Option<Estado>,
    painel: Painel,
    carimbos: Option<[String; 3]>,
    token_atual: Option<u64>,
    token_pendente: Option<u64>,
}

impl Default for Estoque {
    fn default() -> Self {
        Estoque::com_leitores(leitores_confirmados())
    }
}

impl Estoque {
    pub fn com_leitores(leitores: Leitores) -> Estoque {
        Estoque {
            leitores,
            sessao: None,
            estado: None,
            painel: Painel::default(),
            carimbos: None,
            token_atual: None,
            token_pendente: None,
        }
    }

    /// Recalcula no instante `agora` sem registrar amostra nem chamar leitores.
    pub fn painel(&self, entrada: Option<&Js>, agora: f64) -> Painel {
        let Some(entrada) = entrada.filter(|e| e.truthy()) else { return Painel::default() };
        if entrada.get("sessao") != self.sessao.as_ref() {
            return Painel::default();
        }
        let base = match &self.estado {
            Some(estado) if agora.is_finite() => painel_de(Some(&calcular(&estado.para_js(), agora, &Js::Null))),
            _ => self.painel.clone(),
        };
        Painel::novo(GRUPOS.map(|c| {
            let fresco = self.carimbos.as_ref().is_some_and(|k| k[c as usize] == carimbo(c, entrada))
                && campos_do_grupo(c).iter().all(|campo| entrada.get(campo).is_some_and(|v| *v != Js::Null));
            if fresco {
                base.grupos[c as usize].clone()
            } else {
                PainelGrupo::default()
            }
        }))
    }

    /// Token da tentativa de resumo criada na última leitura.
    pub fn tentativa_resumo(&self) -> Option<u64> {
        self.token_atual
    }

    /// Entrega o resultado da tentativa mais recente a `confirmar(token, ok, agora)`, uma vez só.
    pub fn resultado_resumo(&mut self, ok: bool, agora: f64, confirmar: impl FnOnce(u64, bool, f64)) {
        if let Some(token) = self.token_pendente.take() {
            confirmar(token, ok, agora);
        }
    }

    /// Registra a leitura e devolve as mensagens a enviar.
    pub fn ler(&mut self, entrada: Option<&Js>, agora: f64, ligado: bool, resumo: Option<&mut dyn Resumo>) -> Vec<String> {
        let entrada = entrada.filter(|e| e.truthy());
        let resumo_ligado = resumo.as_ref().is_some_and(|r| r.ligado());
        self.token_atual = None;
        let sessao = entrada.and_then(|e| e.get("sessao"));
        if entrada.is_none() || sessao != self.sessao.as_ref() {
            self.estado = None;
            self.sessao = sessao.cloned();
            self.painel = Painel::default();
            self.carimbos = None;
        }
        let Some(entrada) = entrada else { return Vec::new() };
        let anterior_estado = self.estado.as_ref().map(Estado::para_js).unwrap_or_default();
        let estado = registrar_confirmado(&anterior_estado, entrada, agora, &self.leitores);
        let relatorio = calcular(&estado.para_js(), agora, &Js::Null);
        self.estado = Some(estado);
        self.carimbos = Some(GRUPOS.map(|c| carimbo(c, entrada)));
        let anterior = std::mem::replace(&mut self.painel, painel_de(Some(&relatorio)));
        if (!ligado && !resumo_ligado) || !self.painel.grupos.iter().any(|g| g.disponivel) {
            return Vec::new();
        }

        let mut mensagens: Vec<String> = relatorio
            .avisos()
            .filter(|&(c, tipo, _)| ligado && anterior.grupos[c as usize].aviso != Some(tipo))
            .map(|(_, _, texto)| texto.to_string())
            .collect();
        // Sem destino pronto, em silêncio ou com tentativa viva: nada sai e as 6 h não são consumidas.
        if let Some(resumo) = resumo.filter(|_| resumo_ligado) {
            let ultimo = horario(resumo.ultimo(), agora);
            let pendente = horario(resumo.pendente_em(), agora);
            let venceu = ultimo.is_none_or(|u| agora - u >= JANELA_LONGA_MS);
            let pode_tentar = pendente.is_none_or(|p| agora - p >= RESUMO_RETRY_MS);
            if venceu
                && pode_tentar
                && !resumo.em_voo()
                && resumo.silenciado() == Ok(false)
                && resumo.destino_ok() == Ok(true)
            {
                if let Some(token) = resumo.marcar_tentativa(agora) {
                    self.token_atual = Some(token);
                    self.token_pendente = Some(token);
                    mensagens.push(texto_resumo(&self.painel));
                }
            }
        }
        mensagens
    }
}
