//! Entrada diária: conferir, ir ao Centro, curar, escolher o andar, confirmar
//! uma vez só e, se nada estiver em dúvida, voltar para a hunt.
//!
//! O avanço vem sempre do que o jogo mostra num retrato posterior, nunca de
//! "o clique foi mandado". Cada clique sai no máximo uma vez por tentativa.

use crate::intencao::Acao;
use crate::registro::Situacao;
use crate::relogio::{ate_renovacao, dia_da_torre, na_janela, Ms, HORA, MINUTO};
use crate::retrato::{Caixa, Confirmacao, Controle, EstadoEntrada, JanelaTorre, Local, Modal, Pagina, Recompensa, ALVOS};
use crate::retrato::normalizar_jogador;
use crate::sessao::{tela_limpa, toques, Ctx};
use crate::torre::numero_novo;
use crate::{Homologacao, Motivo};
use std::collections::BTreeMap;

const NOVA_TENTATIVA: Ms = 10 * MINUTO;
const SEM_TOKENS: Ms = HORA;
/// A automática não começa em cima de quem acabou de mexer na conta.
const CONTA_PARADA: Ms = MINUTO;
/// A leitura que libera o "Sim" precisa ser deste segundo.
const SIM_FRESCO: Ms = 1_000;
const ESPERA_FIM: Ms = 8_000;
const VOLTA_MAX: Ms = 3 * MINUTO;
/// Não começa tão perto das 18h: normalmente bastam uns 3 min e meio.
const FOLGA: Ms = 5 * MINUTO;
/// Leituras espaçadas alongam a tentativa além disso. Neste fim de dia ela para:
/// a validade da ordem e a espera pela Torre têm de caber antes das 18h.
const FOLGA_FINAL: Ms = 30_000;
/// Quanto espera a Torre aparecer depois do "Sim".
const ESPERA_TORRE: Ms = 20_000;
/// Vezes por dia que a automática mexe na conta de um jogador sem conseguir entrar.
const TENTATIVAS_POR_DIA: u32 = 5;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Pedido {
    /// Só abre, lê e fecha a janela da Torre. Nunca confirma nada.
    Conferir,
    /// GASTA Boss Tokens. `apesar_de`: a tentativa sem resposta que a pessoa viu
    /// na tela (`Situacao::Tentada`), conferiu na conta e quer repetir. Só vale
    /// para essa: se a marca for outra, ou nenhuma, o pedido é recusado.
    Entrar { apesar_de: Option<String> },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Fase {
    Ociosa,
    Abrindo,
    Lendo,
    Fechando,
    Ensaiando,
    IndoCentro,
    Curando,
    Selecionando,
    Entrando,
    Marcando,
    Confirmando,
    NaTorre,
    Voltando,
}

/// O que a janela da Torre disse, de quem e quando.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Consulta {
    pub jogador: String,
    pub dia: String,
    pub em: Ms,
    pub estado: EstadoEntrada,
    /// `None`: preço ou saldo ilegível.
    pub pode_pagar: Option<bool>,
}

#[derive(Debug)]
struct Tentativa {
    id: String,
    pedido: Option<Pedido>,
    dia: String,
    /// Versão e preços em que a tentativa começou. Outra versão, mesmo que
    /// também homologada, tem outra tabela: a tentativa para.
    homologada: Option<Homologacao>,
    toques: (u64, u64),
    /// Segunda abertura, já curado no Centro.
    segunda: bool,
    saiu_da_hunt: bool,
    hunt: Option<String>,
    plano: Option<Plano>,
    janela: Option<u64>,
    entrar: Option<u64>,
    caixa: Option<u64>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Plano {
    alvo: u32,
    custo: u64,
    saldo: u64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Etapa {
    Fechar,
    Telas,
    Curar,
    Recarregar,
}

#[derive(Debug)]
struct Volta {
    hunt: Option<String>,
    subiu: bool,
    janela: Option<u64>,
    toques: (u64, u64),
    inicio: Ms,
    etapa: Etapa,
}

enum Passo {
    Espera,
    Mudou,
    Pede(Acao),
}

enum Parada {
    /// Não vale mais (pessoa, preferência, horário, lugar): nenhum efeito.
    Cancelada(Motivo),
    /// Não deu: fecha a janela que o app abriu e volta, se tiver certeza.
    Falha(Motivo),
    /// Depois do "Sim" sem ver a Torre: nenhum efeito, e a marca fica.
    Duvida,
}

#[derive(Debug)]
pub(crate) struct Entrada {
    fase: Fase,
    desde: Ms,
    /// Ordem já autorizada nesta fase; com ela, só resta esperar a prova.
    ordem: Option<u64>,
    tentativa: Option<Tentativa>,
    volta: Option<Volta>,
    /// Última vez em que o jogo mostrou a conta fora da Torre.
    fora_em: Option<Ms>,
    visto_na_torre: Ms,
    feita: Option<(String, String)>,
    feita_apos: Ms,
    consulta: Option<Consulta>,
    ultima_subida: Option<u64>,
    proxima: BTreeMap<String, Ms>,
    /// Por jogador: dia e quantas tentativas automáticas já mexeram na conta.
    mexidas: BTreeMap<String, (String, u32)>,
    pub aviso: Motivo,
}

/// Os textos exatos da caixa de confirmação. Qualquer outra frase, preço ou
/// andar deixa a lista diferente, e lista diferente não é confirmada.
/// Forma lida no cliente público 1.572.14; não homologada no jogo real.
pub(crate) fn textos_da_caixa(alvo: u32, custo: u64, saldo: u64) -> Option<Vec<String>> {
    let resta = saldo.checked_sub(custo)?;
    let (c, s, r) = (milhar(custo), milhar(saldo), milhar(resta));
    Some(vec![
        "Entrar na Torre?".into(),
        format!("−{c}"),
        format!("Subir até: Andar {alvo}"),
        format!("Você tem {s} Boss Tokens e fica com {r} depois de entrar."),
        "É uma entrada por dia. A cura da escolha é de 15%.".into(),
        format!("Subir (×{c})"),
        "Não".into(),
    ])
}

fn milhar(n: u64) -> String {
    let d = n.to_string();
    let mut s = String::new();
    for (i, ch) in d.chars().enumerate() {
        if i > 0 && (d.len() - i) % 3 == 0 {
            s.push('.');
        }
        s.push(ch);
    }
    s
}

/// (custos, saldo) só se TODOS os andares e o saldo forem legíveis e únicos.
fn precos(j: &JanelaTorre) -> Option<(BTreeMap<u32, u64>, u64)> {
    let saldo = j.saldo?;
    let mut custos = BTreeMap::new();
    for a in &j.andares {
        if !ALVOS.contains(&a.alvo) || custos.insert(a.alvo, a.custo.filter(|c| *c > 0)?).is_some() {
            return None;
        }
    }
    (!custos.is_empty()).then_some((custos, saldo))
}

fn planejar(j: &JanelaTorre, desejado: u32) -> Option<Option<Plano>> {
    let (custos, saldo) = precos(j)?;
    Some(
        j.andares
            .iter()
            .filter(|a| a.alvo <= desejado && a.botao == Controle::Livre && custos[&a.alvo] <= saldo)
            .max_by_key(|a| a.alvo)
            .map(|a| Plano { alvo: a.alvo, custo: custos[&a.alvo], saldo }),
    )
}

fn marca_esperada(pedido: Option<&Pedido>, s: &Situacao) -> bool {
    match (pedido, s) {
        (Some(Pedido::Entrar { apesar_de: Some(vista) }), s) => *s == Situacao::Tentada(vista),
        (_, s) => *s == Situacao::Livre,
    }
}

impl Tentativa {
    fn automatica(&self) -> bool {
        self.pedido.is_none()
    }
    fn so_confere(&self) -> bool {
        self.pedido == Some(Pedido::Conferir)
    }
    /// A marca do dia está como esta tentativa espera antes de gravar a dela.
    fn pode_marcar(&self, s: &Situacao) -> bool {
        marca_esperada(self.pedido.as_ref(), s)
    }
    fn refaz(&self) -> Option<&String> {
        match &self.pedido {
            Some(Pedido::Entrar { apesar_de }) => apesar_de.as_ref(),
            _ => None,
        }
    }

    /// A janela que ESTA tentativa abriu, e nenhuma outra.
    fn janela<'a>(&self, p: &'a Pagina) -> Option<&'a JanelaTorre> {
        p.janela.as_ref().filter(|j| p.modal == Some(Modal::Torre) && Some(j.id) == self.janela)
    }

    /// Janela, estado, preço, saldo e seleção iguais aos da primeira conferência.
    fn pronta(&self, p: &Pagina) -> Result<(u64, Plano), Motivo> {
        let j = self.janela(p).ok_or("a janela da Torre não é mais a que o app abriu")?;
        let plano = self.plano.ok_or("sem preço conferido")?;
        if j.estado != Some(EstadoEntrada::Livre) {
            return Err("a entrada de hoje deixou de estar livre");
        }
        let (custos, saldo) = precos(j).ok_or("não deu para ler o preço ou o saldo")?;
        if saldo != plano.saldo || custos.get(&plano.alvo) != Some(&plano.custo) {
            return Err("o preço ou o saldo mudou desde a conferência");
        }
        Ok((j.id, plano))
    }

    fn selecionada(&self, p: &Pagina) -> bool {
        let mut on = self.janela(p).into_iter().flat_map(|j| &j.andares).filter(|a| a.selecionado);
        let unica = on.next();
        on.next().is_none() && unica.is_some_and(|a| self.plano.is_some_and(|x| x.alvo == a.alvo) && a.botao == Controle::Livre)
    }

    /// A caixa que nasceu do nosso "Entrar", com os textos exatos.
    fn caixa<'a>(&self, p: &'a Pagina) -> Result<(&'a Caixa, u64, Plano), Motivo> {
        let (janela, plano) = self.pronta(p)?;
        if !self.selecionada(p) {
            return Err("o andar selecionado mudou");
        }
        let Some(Confirmacao::Aberta { caixa }) = &p.confirmacao else {
            return Err("a confirmação sumiu");
        };
        if caixa.criada_por.is_none() || caixa.criada_por != self.entrar || self.caixa.is_some_and(|c| c != caixa.id) {
            return Err("confirmação que o app não abriu");
        }
        let lidos: Vec<String> = caixa.textos.iter().map(|t| t.split_whitespace().collect::<Vec<_>>().join(" ")).collect();
        if textos_da_caixa(plano.alvo, plano.custo, plano.saldo).as_ref() != Some(&lidos) {
            return Err("a confirmação não é exatamente a esperada");
        }
        if p.recompensa != Some(Recompensa::Nenhuma) {
            return Err("há uma tela de recompensa aberta");
        }
        Ok((caixa, janela, plano))
    }
}

impl Default for Entrada {
    fn default() -> Self {
        Self {
            fase: Fase::Ociosa,
            desde: 0,
            ordem: None,
            tentativa: None,
            volta: None,
            fora_em: None,
            visto_na_torre: 0,
            feita: None,
            feita_apos: 0,
            consulta: None,
            ultima_subida: None,
            proxima: BTreeMap::new(),
            mexidas: BTreeMap::new(),
            aviso: "",
        }
    }
}

impl Entrada {
    pub fn fase(&self) -> Fase {
        self.fase
    }

    pub fn consulta(&self) -> Option<&Consulta> {
        self.consulta.as_ref()
    }

    /// Sessão invalidada: nada em andamento continua. Só os limites entre
    /// tentativas, que são por jogador, sobrevivem.
    pub fn zerar(&mut self, motivo: Motivo) {
        let aviso = match self.fase {
            Fase::Ociosa => self.aviso,
            Fase::Confirmando if self.ordem.is_some() => DUVIDA,
            _ => motivo,
        };
        let (proxima, mexidas) = (std::mem::take(&mut self.proxima), std::mem::take(&mut self.mexidas));
        *self = Self { proxima, mexidas, aviso, ..Self::default() };
    }

    fn ir(&mut self, fase: Fase, agora: Ms) {
        self.fase = fase;
        self.desde = agora;
        self.ordem = None;
    }

    fn fim(&mut self, aviso: Motivo) {
        self.fase = Fase::Ociosa;
        self.ordem = None;
        self.tentativa = None;
        self.volta = None;
        self.aviso = aviso;
    }

    pub fn observar(&mut self, c: &Ctx) {
        let agora = c.agora();
        if let Some(t) = self.proxima.get_mut(c.jogador) {
            *t = (*t).min(agora + SEM_TOKENS); // relógio que voltou não prende para sempre
        }
        let Some((local, em)) = c.local() else { return };
        let Local::Torre { subida, .. } = local else {
            // `Outro` não prova que saiu.
            if matches!(local, Local::Hunt { .. } | Local::Centro) {
                self.fora_em = Some(c.r.ultimo_estado_em.max(em));
            }
            return;
        };
        let nova = self.ultima_subida.replace(*subida) != Some(*subida);
        // "Feita" só com a entrada vista, e só se as duas pontas são do mesmo dia.
        if let Some(fora) = self.fora_em.take().filter(|_| nova) {
            let dia = dia_da_torre(em);
            if dia_da_torre(fora) == dia {
                self.feita = Some((c.jogador.to_owned(), dia));
                self.feita_apos = 0;
            }
        }
        if self.fase == Fase::NaTorre {
            self.visto_na_torre = em;
            if let (Some(v), (app, Some(pag))) = (&mut self.volta, toques(c.r)) {
                v.toques = (app, pag); // mexer durante a subida não cancela a volta
            }
        }
    }

    pub fn pedir(&mut self, pedido: Pedido, c: &Ctx, restaurando: bool) -> Result<(), Motivo> {
        if self.fase != Fase::Ociosa {
            return Err("a Torre já está ocupada nesta conta");
        }
        self.pode_comecar(Some(&pedido), c, restaurando)?;
        self.comecar(Some(pedido), c);
        Ok(())
    }

    fn pode_comecar(&self, pedido: Option<&Pedido>, c: &Ctx, restaurando: bool) -> Result<(), Motivo> {
        let p = c.pagina().ok_or("a página do jogo não está pronta")?;
        if !tela_limpa(p) {
            return Err("há uma janela do jogo aberta");
        }
        if c.r.outra_automacao || restaurando {
            return Err("outra automação está usando a conta");
        }
        if !matches!(c.local(), Some((Local::Hunt { .. } | Local::Centro, _))) {
            return Err("não sei se a conta está na hunt ou no Centro");
        }
        if pedido != Some(&Pedido::Conferir) {
            // Sem leitor homologado, nem sai da hunt.
            if c.homologada(p).is_none() {
                return Err(SEM_HOMOLOGACAO);
            }
            if ate_renovacao(c.agora()) <= FOLGA {
                return Err("perto demais da renovação das 18h");
            }
            let dia = dia_da_torre(c.agora());
            // Vista na tela, mesmo que o disco ainda não tenha aceitado a marca.
            if self.feita.as_ref().is_some_and(|(j, d)| j == c.jogador && *d == dia) {
                return Err("Torre de hoje já feita");
            }
            match c.reg.consultar(c.jogador, &dia) {
                s if marca_esperada(pedido, &s) => {}
                Situacao::Livre => return Err("a tentativa que você viu não é mais a do dia"),
                Situacao::Tentada(_) => return Err("entrada já tentada hoje: confira a conta"),
                Situacao::Feita => return Err("Torre de hoje já feita"),
                Situacao::Desconhecida => return Err("não sei se a Torre de hoje já foi feita"),
            }
        }
        if pedido.is_none() {
            if !c.r.preferencias.entrada {
                return Err("entrada automática desligada");
            }
            if !autorizou(c) {
                return Err(LIGADA_POR_OUTRO);
            }
            if !na_janela(c.agora(), c.r.preferencias.hora) {
                return Err("fora do horário de entrada");
            }
            if c.r.ampliada || c.agora() - c.parada_desde < CONTA_PARADA {
                return Err("você está usando a conta");
            }
            if self.proxima.get(c.jogador).is_some_and(|t| c.agora() < *t) {
                return Err("esperando para tentar de novo");
            }
            let hoje = dia_da_torre(c.agora());
            if self.mexidas.get(c.jogador).is_some_and(|(d, n)| *d == hoje && *n >= TENTATIVAS_POR_DIA) {
                return Err("não consegui entrar em várias tentativas hoje: confira a conta");
            }
        }
        Ok(())
    }

    fn comecar(&mut self, pedido: Option<Pedido>, c: &Ctx) {
        let agora = c.agora();
        let Some(p) = c.pagina() else { return };
        self.tentativa = Some(Tentativa {
            id: format!("{}-{}-{}", c.r.conta, numero_novo(agora), c.r.conexao),
            pedido,
            dia: dia_da_torre(agora),
            homologada: c.homologada(p).copied(),
            toques: (c.r.toques, p.toques),
            segunda: false,
            saiu_da_hunt: false,
            hunt: match c.local() {
                Some((Local::Hunt { hunt }, _)) => Some(hunt.clone()),
                _ => None,
            },
            plano: None,
            janela: None,
            entrar: None,
            caixa: None,
        });
        self.proxima.insert(c.jogador.to_owned(), agora + NOVA_TENTATIVA);
        self.aviso = "conferindo a Torre de hoje";
        self.ir(Fase::Abrindo, agora);
    }

    /// A mesma função propõe e reconfere: a ordem só sai se, com o retrato
    /// novo, ela pedir de novo exatamente a mesma ação.
    pub fn decidir(&mut self, c: &Ctx, restaurando: bool) -> Option<Acao> {
        if let Some((jogador, dia)) = &self.feita {
            if matches!(c.reg.consultar(jogador, dia), Situacao::Livre | Situacao::Tentada(_)) {
                if c.agora() >= self.feita_apos {
                    return Some(Acao::GravarFeita { jogador: jogador.clone(), dia: dia.clone() });
                }
            } else {
                self.feita = None;
            }
        }
        if self.fase == Fase::Ociosa {
            match self.pode_comecar(None, c, restaurando) {
                Ok(()) => self.comecar(None, c),
                Err(m) if m == LIGADA_POR_OUTRO => self.aviso = m,
                Err(_) => {}
            }
        }
        for _ in 0..16 {
            let passo = match self.fase {
                Fase::Ociosa => return None,
                Fase::NaTorre => self.na_torre(c),
                Fase::Voltando => self.voltar(c, restaurando),
                _ => match self.avancar(c, restaurando) {
                    Ok(p) => p,
                    Err(parada) => {
                        self.parar(parada, c);
                        Passo::Mudou
                    }
                },
            };
            match passo {
                Passo::Espera => return None,
                Passo::Pede(a) => return Some(a),
                Passo::Mudou => {}
            }
        }
        None
    }

    pub fn autorizada(&mut self, acao: &Acao, id: u64, c: &Ctx) {
        let agora = c.agora();
        if matches!(acao, Acao::GravarFeita { .. }) {
            self.feita_apos = agora + NOVA_TENTATIVA;
            return;
        }
        self.ordem = Some(id);
        self.desde = agora;
        match (acao, &mut self.tentativa) {
            (Acao::IrAoCentro, Some(t)) => t.saiu_da_hunt = true,
            (Acao::ApertarEntrar { .. }, Some(t)) => t.entrar = Some(id),
            (Acao::ApertarSim { .. }, _) => self.aviso = "confirmando a entrada",
            (Acao::RecarregarNaHunt { .. }, _) => {
                let subiu = self.volta.as_ref().is_some_and(|v| v.subiu);
                self.fim(if subiu { "pedi a volta para a hunt; ainda não confirmada" } else { self.aviso });
            }
            _ => {}
        }
    }

    fn parar(&mut self, parada: Parada, c: &Ctx) {
        let agora = c.agora();
        match parada {
            Parada::Cancelada(m) => self.fim(m),
            Parada::Duvida => self.fim(DUVIDA),
            Parada::Falha(m) => {
                let Some(t) = self.tentativa.take() else { return self.fim(m) };
                self.volta = Some(Volta {
                    hunt: t.hunt.filter(|_| t.saiu_da_hunt),
                    subiu: false,
                    janela: t.janela,
                    toques: t.toques,
                    inicio: agora,
                    etapa: Etapa::Fechar,
                });
                self.aviso = m;
                self.ir(Fase::Voltando, agora);
            }
        }
    }

    /// O que cancela a tentativa em qualquer passo antes do "Sim".
    fn negar(&self, t: &Tentativa, c: &Ctx, restaurando: bool) -> Result<(), Motivo> {
        let agora = c.agora();
        if c.r.toques != t.toques.0 || c.r.pagina.as_ref().is_some_and(|p| p.toques != t.toques.1) {
            return Err("você mexeu na conta");
        }
        if dia_da_torre(agora) != t.dia {
            return Err("a Torre renovou no meio da tentativa");
        }
        if let Some(p) = c.r.pagina.as_ref().filter(|_| !t.so_confere()) {
            match c.homologada(p) {
                None => return Err(SEM_HOMOLOGACAO),
                agora if agora != t.homologada.as_ref() => return Err("a versão do jogo mudou no meio da tentativa"),
                _ => {}
            }
        }
        if t.automatica() {
            if !autorizou(c) || !c.r.preferencias.entrada || !na_janela(agora, c.r.preferencias.hora) {
                return Err("fora do horário de entrada");
            }
            if c.r.ampliada {
                return Err("você está usando a conta");
            }
        }
        if c.r.outra_automacao || restaurando {
            return Err("outra automação está usando a conta");
        }
        let certo = match c.local() {
            Some((Local::Centro, _)) => true,
            Some((Local::Hunt { hunt }, _)) => {
                matches!(self.fase, Fase::Abrindo | Fase::Lendo | Fase::Fechando | Fase::Ensaiando | Fase::IndoCentro)
                    && !t.segunda
                    && t.hunt.as_ref() == Some(hunt)
            }
            // No caminho o lugar pode ficar ilegível; o prazo da fase resolve.
            None => self.fase == Fase::IndoCentro && self.ordem.is_some(),
            _ => false,
        };
        certo.then_some(()).ok_or("a conta não está mais onde deveria")
    }

    fn avancar(&mut self, c: &Ctx, restaurando: bool) -> Result<Passo, Parada> {
        use Parada::{Cancelada, Falha};
        let agora = c.agora();
        let passou = agora.saturating_sub(self.desde);
        let mandado = self.ordem.is_some();

        if self.fase == Fase::Confirmando && mandado {
            // O clique pode ter valido. Só a Torre na tela resolve.
            return match c.local() {
                Some((Local::Torre { .. }, em)) if em > self.desde => {
                    self.visto_na_torre = em;
                    let t = self.tentativa.take().ok_or(Parada::Duvida)?;
                    self.feita = Some((c.jogador.to_owned(), t.dia));
                    self.feita_apos = 0;
                    self.volta = Some(Volta {
                        hunt: t.hunt.filter(|_| t.saiu_da_hunt),
                        subiu: true,
                        janela: t.janela,
                        toques: t.toques,
                        inicio: agora,
                        etapa: Etapa::Fechar,
                    });
                    self.aviso = "na Torre";
                    let sim_em = self.desde;
                    self.ir(Fase::NaTorre, sim_em);
                    Ok(Passo::Mudou)
                }
                _ if passou > ESPERA_TORRE => Err(Parada::Duvida),
                _ => Ok(Passo::Espera),
            };
        }

        let t = self.tentativa.as_ref().ok_or(Cancelada("sem tentativa"))?;
        self.negar(t, c, restaurando).map_err(Cancelada)?;
        if !t.so_confere() && ate_renovacao(agora) <= FOLGA_FINAL {
            return Err(Falha("perto demais da renovação das 18h"));
        }
        let limite = match (self.fase, mandado) {
            (Fase::IndoCentro, false) => 30_000, // o jogo segura o botão no combate
            (Fase::IndoCentro, true) => 45_000,
            (Fase::Curando, true) => 20_000,
            (Fase::Marcando, _) => 10_000,
            _ => 6_000,
        };
        let espera = |porque: Motivo| if passou > limite { Err(Falha(porque)) } else { Ok(Passo::Espera) };
        let Some(p) = c.pagina() else { return espera("a página parou de responder") };
        // Leitura feita antes do clique não prova o efeito dele.
        if mandado && p.em <= self.desde {
            return espera("a página parou de responder");
        }
        let sem_confirmacao = p.confirmacao == Some(Confirmacao::Nenhuma) && p.recompensa == Some(Recompensa::Nenhuma);

        match self.fase {
            Fase::Abrindo if !mandado => {
                if !tela_limpa(p) {
                    return Err(Falha("há uma janela do jogo aberta"));
                }
                if p.botoes.abrir_torre != Controle::Livre {
                    return espera("o botão da Torre não está disponível");
                }
                Ok(Passo::Pede(Acao::AbrirTorre))
            }
            Fase::Abrindo => {
                if !sem_confirmacao || p.modal == Some(Modal::Outra) {
                    return Err(Falha("abriu outra janela no lugar da Torre"));
                }
                let Some(j) = p.janela.as_ref().filter(|_| p.modal == Some(Modal::Torre)) else {
                    return espera("a janela da Torre não abriu");
                };
                if j.aberta_por != self.ordem {
                    return Err(Falha("a janela da Torre não foi aberta pelo app"));
                }
                let id = j.id;
                self.tentativa.as_mut().ok_or(Cancelada("sem tentativa"))?.janela = Some(id);
                self.ir(Fase::Lendo, agora);
                Ok(Passo::Mudou)
            }
            Fase::Lendo => {
                let j = t.janela(p).ok_or(Falha("a janela da Torre não é mais a que o app abriu"))?;
                let Some(estado) = j.estado else { return espera("a janela da Torre não carregou") };
                let plano = planejar(j, c.r.preferencias.alvo);
                let consulta = Consulta {
                    jogador: c.jogador.to_owned(),
                    dia: t.dia.clone(),
                    em: p.em,
                    estado,
                    pode_pagar: planejar(j, 100).map(|x| x.is_some()),
                };
                let (so_confere, segunda, antes) = (t.so_confere(), t.segunda, t.plano);
                self.consulta = Some(consulta);
                if estado == EstadoEntrada::Usada {
                    self.feita = Some((c.jogador.to_owned(), dia_da_torre(agora)));
                    self.feita_apos = 0;
                }
                if so_confere {
                    self.aviso = "Torre conferida";
                    self.ir(Fase::Fechando, agora);
                    return Ok(Passo::Mudou);
                }
                match estado {
                    EstadoEntrada::Livre => {}
                    EstadoEntrada::Usada => return Err(Falha("entrada de hoje já usada")),
                    EstadoEntrada::EmCurso => return Err(Falha("subida em andamento")),
                    EstadoEntrada::Fechada => return Err(Falha("a Torre está fechada")),
                }
                let Some(plano) = plano else {
                    return Err(Falha("não deu para ler o preço ou o saldo de Boss Tokens"));
                };
                let Some(plano) = plano else {
                    self.proxima.insert(c.jogador.to_owned(), agora + SEM_TOKENS);
                    return Err(Falha("sem Boss Tokens para entrar"));
                };
                let certo = |a: &crate::retrato::Andar| {
                    c.homologada(p).is_some_and(|h| h.precos.iter().any(|&(alvo, custo)| (alvo, Some(custo)) == (a.alvo, a.custo)))
                };
                if !j.andares.iter().all(certo) {
                    return Err(Falha("o preço mudou: não é o conferido para esta versão do jogo"));
                }
                if segunda {
                    if antes != Some(plano) {
                        return Err(Falha("o preço ou o saldo mudou desde a conferência"));
                    }
                    self.ir(Fase::Selecionando, agora);
                } else {
                    self.tentativa.as_mut().ok_or(Cancelada("sem tentativa"))?.plano = Some(plano);
                    self.ir(Fase::Fechando, agora);
                }
                Ok(Passo::Mudou)
            }
            Fase::Fechando if !mandado => {
                let j = t.janela(p).ok_or(Falha("a janela da Torre não é mais a que o app abriu"))?;
                if !sem_confirmacao || p.botoes.fechar_modal != Controle::Livre {
                    return espera("não deu para fechar a janela da Torre");
                }
                Ok(Passo::Pede(Acao::FecharTorre { janela: j.id }))
            }
            Fase::Fechando => {
                if !tela_limpa(p) {
                    return espera("a janela da Torre não fechou");
                }
                if t.so_confere() {
                    self.fim("Torre conferida");
                } else {
                    self.ir(Fase::Ensaiando, agora);
                }
                Ok(Passo::Mudou)
            }
            Fase::Ensaiando => {
                // Repetição pedida pela pessoa: o dia já tem marca, e o ensaio a apagaria.
                if t.refaz().is_none() && !c.reg.ensaiou(c.jogador, &t.dia, &t.id) {
                    if mandado {
                        return espera("não deu para gravar no disco: a conta nem saiu do lugar");
                    }
                    let (jogador, dia, tentativa) = (c.jogador.to_owned(), t.dia.clone(), t.id.clone());
                    return Ok(Passo::Pede(Acao::GravarEnsaio { jogador, dia, tentativa }));
                }
                if t.automatica() {
                    let conta = self.mexidas.entry(c.jogador.to_owned()).or_default();
                    if conta.0 != t.dia {
                        *conta = (t.dia.clone(), 0);
                    }
                    conta.1 += 1;
                }
                self.ir(if c.no_centro() { Fase::Curando } else { Fase::IndoCentro }, agora);
                Ok(Passo::Mudou)
            }
            Fase::IndoCentro => {
                if c.no_centro() {
                    self.ir(Fase::Curando, agora);
                    return Ok(Passo::Mudou);
                }
                if mandado {
                    return espera("não conseguiu ir ao Centro");
                }
                if !tela_limpa(p) {
                    return Err(Falha("há uma janela do jogo aberta"));
                }
                if p.botoes.ir_centro != Controle::Livre {
                    return espera("o botão do Centro não está disponível");
                }
                Ok(Passo::Pede(Acao::IrAoCentro))
            }
            Fase::Curando => {
                // Lugar dito há muito tempo: só a resposta da enfermeira prova o Centro.
                let lugar = mandado || matches!(c.local(), Some((_, em)) if c.recente(em));
                if lugar && c.equipe_inteira(if mandado { self.desde } else { 0 }) {
                    self.tentativa.as_mut().ok_or(Cancelada("sem tentativa"))?.segunda = true;
                    self.ir(Fase::Abrindo, agora);
                    return Ok(Passo::Mudou);
                }
                if mandado {
                    return espera("não deu para confirmar a cura da equipe");
                }
                if !tela_limpa(p) {
                    return Err(Falha("há uma janela do jogo aberta"));
                }
                if p.botoes.curar != Controle::Livre {
                    return espera("a enfermeira não está disponível");
                }
                Ok(Passo::Pede(Acao::Curar))
            }
            Fase::Selecionando => {
                exigir_equipe(c)?;
                let (janela, plano) = t.pronta(p).map_err(Falha)?;
                if !sem_confirmacao {
                    return Err(Falha("outra confirmação aberta"));
                }
                if t.selecionada(p) {
                    self.ir(Fase::Entrando, agora);
                    return Ok(Passo::Mudou);
                }
                if mandado {
                    return espera("o andar não ficou selecionado");
                }
                Ok(Passo::Pede(Acao::SelecionarAndar { janela, alvo: plano.alvo }))
            }
            Fase::Entrando if !mandado => {
                exigir_equipe(c)?;
                let (janela, plano) = t.pronta(p).map_err(Falha)?;
                if !sem_confirmacao {
                    return Err(Falha("outra confirmação aberta"));
                }
                if !t.selecionada(p) {
                    return Err(Falha("o andar selecionado mudou"));
                }
                if t.janela(p).is_none_or(|j| j.entrar != Controle::Livre) {
                    return espera("o botão Entrar não liberou");
                }
                let Plano { alvo, custo, saldo } = plano;
                Ok(Passo::Pede(Acao::ApertarEntrar { janela, alvo, custo, saldo }))
            }
            Fase::Entrando => {
                if p.confirmacao == Some(Confirmacao::Nenhuma) {
                    return espera("a confirmação não apareceu");
                }
                let id = t.caixa(p).map_err(Falha)?.0.id;
                self.tentativa.as_mut().ok_or(Cancelada("sem tentativa"))?.caixa = Some(id);
                self.ir(Fase::Marcando, agora);
                Ok(Passo::Mudou)
            }
            Fase::Marcando | Fase::Confirmando => {
                exigir_equipe(c)?;
                let (caixa, janela, plano) = t.caixa(p).map_err(Falha)?;
                if caixa.sim != Controle::Livre {
                    return espera("o botão da confirmação está coberto");
                }
                let minha = c.reg.consultar(c.jogador, &t.dia) == Situacao::Tentada(&t.id);
                if self.fase == Fase::Marcando {
                    if mandado && minha {
                        self.ir(Fase::Confirmando, agora);
                        return Ok(Passo::Mudou);
                    }
                    return match c.reg.consultar(c.jogador, &t.dia) {
                        s if t.pode_marcar(&s) && mandado => {
                            espera("não deu para gravar a tentativa no disco: nada foi confirmado")
                        }
                        s if t.pode_marcar(&s) => Ok(Passo::Pede(Acao::GravarTentativa {
                            jogador: c.jogador.to_owned(),
                            dia: t.dia.clone(),
                            tentativa: t.id.clone(),
                            refazer: t.refaz().cloned(),
                        })),
                        Situacao::Tentada(_) => Err(Falha("entrada já tentada hoje: confira a conta")),
                        _ => Err(Falha("não sei se a Torre de hoje já foi feita")),
                    };
                }
                if !minha {
                    return Err(Falha("a marca da tentativa não é desta entrada"));
                }
                if agora - p.em > SIM_FRESCO {
                    return espera("a página parou de responder");
                }
                let versao = c.homologada(p).ok_or(Cancelada(SEM_HOMOLOGACAO))?.versao.to_owned();
                Ok(Passo::Pede(Acao::ApertarSim {
                    versao,
                    janela,
                    caixa: caixa.id,
                    alvo: plano.alvo,
                    custo: plano.custo,
                    saldo: plano.saldo,
                    textos: caixa.textos.clone(),
                    tentativa: t.id.clone(),
                }))
            }
            Fase::Ociosa | Fase::NaTorre | Fase::Voltando => Ok(Passo::Espera),
        }
    }

    fn na_torre(&mut self, c: &Ctx) -> Passo {
        let agora = c.agora();
        let Some(v) = &mut self.volta else {
            self.fim("");
            return Passo::Mudou;
        };
        match c.local() {
            None => Passo::Espera, // andar ou lugar ilegível não é saída
            Some((Local::Torre { .. }, _)) => {
                // A nossa janela aberta cobriria a lista "Equipe".
                let nossa = c.pagina().and_then(|p| {
                    let j = p.janela.as_ref().filter(|j| p.modal == Some(Modal::Torre) && Some(j.id) == v.janela)?;
                    (p.confirmacao == Some(Confirmacao::Nenhuma) && p.botoes.fechar_modal == Controle::Livre).then_some(j.id)
                });
                // Uma vez, e só se ninguém tocou na conta desde o "Sim".
                match nossa {
                    Some(janela) if self.ordem.is_none() && c.parada_desde < self.desde => Passo::Pede(Acao::FecharTorre { janela }),
                    _ => Passo::Espera,
                }
            }
            Some((_, em)) if em > self.visto_na_torre => {
                v.inicio = agora;
                v.etapa = Etapa::Fechar;
                self.aviso = "a subida terminou";
                self.ir(Fase::Voltando, agora);
                Passo::Mudou
            }
            _ => Passo::Espera,
        }
    }

    /// Volta devida. Qualquer dúvida deixa a conta como está, com aviso.
    fn voltar(&mut self, c: &Ctx, restaurando: bool) -> Passo {
        let agora = c.agora();
        let passou = agora.saturating_sub(self.desde);
        let mandado = self.ordem.is_some();
        let Some(v) = &mut self.volta else {
            self.fim("");
            return Passo::Mudou;
        };
        let fim = |e: &mut Self, m: Motivo| {
            e.fim(m);
            Passo::Mudou
        };
        if c.r.toques != v.toques.0 || c.r.pagina.as_ref().is_some_and(|p| p.toques != v.toques.1) {
            return fim(self, "você assumiu a conta: o app não volta para a hunt");
        }
        if agora.saturating_sub(v.inicio) > VOLTA_MAX {
            return fim(self, "não voltou para a hunt: confira a conta");
        }
        if v.subiu && matches!(c.local(), Some((Local::Torre { .. }, _))) {
            self.ir(Fase::NaTorre, agora);
            return Passo::Mudou;
        }
        // Quem mexeu durante a subida pode estar no meio de algo.
        if c.r.outra_automacao || (v.subiu && agora - c.parada_desde < CONTA_PARADA) {
            return Passo::Espera;
        }
        let Some(p) = c.pagina().filter(|p| !mandado || p.em > self.desde) else { return Passo::Espera };

        if v.etapa == Etapa::Fechar {
            let nossa = p.janela.as_ref().filter(|j| p.modal == Some(Modal::Torre) && Some(j.id) == v.janela);
            if let Some(j) = nossa {
                if p.confirmacao != Some(Confirmacao::Nenhuma) {
                    let m = self.aviso;
                    return fim(self, if m.is_empty() { "feche a confirmação da Torre" } else { m });
                }
                if mandado || p.botoes.fechar_modal != Controle::Livre {
                    return Passo::Espera;
                }
                return Passo::Pede(Acao::FecharTorre { janela: j.id });
            }
            v.etapa = Etapa::Telas;
            self.ordem = None;
            self.desde = agora;
            return Passo::Mudou;
        }

        let Some(hunt) = v.hunt.clone() else {
            let m = self.aviso;
            return fim(self, m);
        };
        match c.local() {
            Some((Local::Centro, _)) => {}
            None => return Passo::Espera,
            Some((Local::Hunt { .. }, _)) => {
                let m = if v.subiu { "a conta já está numa hunt" } else { self.aviso };
                return fim(self, m);
            }
            _ => return fim(self, "a conta está em outro lugar: o app não volta para a hunt"),
        }
        if !tela_limpa(p) {
            if p.modal.is_none() || p.confirmacao.is_none() || p.recompensa.is_none() {
                return Passo::Espera;
            }
            return fim(self, "há uma tela aberta: feche e leve a conta para a hunt");
        }
        let (proxima, acao) = match v.etapa {
            Etapa::Fechar | Etapa::Telas => {
                if v.subiu && passou < ESPERA_FIM {
                    return Passo::Espera; // a tela de recompensa pode demorar
                }
                (if v.subiu { Etapa::Curar } else { Etapa::Recarregar }, None)
            }
            Etapa::Curar => {
                if c.equipe_inteira(if mandado { self.desde } else { 0 }) {
                    (Etapa::Recarregar, None)
                } else if mandado || p.botoes.curar != Controle::Livre {
                    if passou > 20_000 {
                        return fim(self, "não deu para confirmar a cura: a conta ficou no Centro");
                    }
                    return Passo::Espera;
                } else {
                    (Etapa::Curar, Some(Acao::Curar))
                }
            }
            Etapa::Recarregar => {
                if restaurando {
                    // Já curada; a devolução tem prazo próprio e vem antes.
                    v.inicio = agora;
                    return Passo::Espera;
                }
                if c.r.ampliada {
                    return Passo::Espera;
                }
                (Etapa::Recarregar, Some(Acao::RecarregarNaHunt { hunt }))
            }
        };
        if let Some(a) = acao {
            return Passo::Pede(a);
        }
        v.etapa = proxima;
        self.ordem = None;
        self.desde = agora;
        Passo::Mudou
    }
}

const LIGADA_POR_OUTRO: Motivo = "a entrada automática foi ligada com outro jogador: ligue de novo para este";
const SEM_HOMOLOGACAO: Motivo = "entrada paga indisponível nesta versão do jogo";
const DUVIDA: Motivo = "confirmei a entrada, mas o jogo não mostrou a Torre: confira a conta (hoje o app não tenta de novo sozinho)";

/// A automática foi ligada com este jogador na conta.
fn autorizou(c: &Ctx) -> bool {
    c.r.preferencias.entrada_de.as_deref().and_then(normalizar_jogador).as_deref() == Some(c.jogador)
}

fn exigir_equipe(c: &Ctx) -> Result<(), Parada> {
    c.equipe_inteira(0).then_some(()).ok_or(Parada::Falha("a equipe não está mais inteira"))
}
