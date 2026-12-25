//! Jogo de mentira: monta retratos, executa só o que a `Torre` autoriza e
//! anota cada efeito. Sem página, sem rede, sem conta real.
#![allow(dead_code)]

use torre::intencao::{Acao, Ordem};
use torre::registro::Registro;
use torre::retrato::*;
use torre::{Fase, Homologacao, Pedido, Torre};

pub const VERSAO: &str = "teste-1";
/// Um Boss Token a cada dez andares.
pub const HOMOLOGADA: Homologacao =
    Homologacao { versao: VERSAO, precos: &[(10, 1), (20, 2), (30, 3), (40, 4), (50, 5), (60, 6), (100, 10)] };
/// 05/12/2026 22:00 UTC = 19h de Brasília.
pub const INICIO: u64 = 1_796_508_000_000;
pub const DIA: &str = "2026-12-05";

pub fn lido<T>(valor: T, em: u64) -> Lido<T> {
    Lido { valor, em }
}

pub fn membro(id: u64, hp: f64, em: u64) -> Membro {
    Membro {
        id,
        hp: Some(hp),
        hp_max: Some(100.0),
        hp_em: em,
        poder: Some(100.0),
        nivel: Some(50.0),
        tem_aoe: Some(false),
        perfil: format!("FIRE-{id}"),
    }
}

pub fn textos(alvo: u32, custo: u64, saldo: u64) -> Vec<String> {
    vec![
        "Entrar na Torre?".into(),
        format!("−{custo}"),
        format!("Subir até: Andar {alvo}"),
        format!("Você tem {saldo} Boss Tokens e fica com {} depois de entrar.", saldo.wrapping_sub(custo)),
        "É uma entrada por dia. A cura da escolha é de 15%.".into(),
        format!("Subir (×{custo})"),
        "Não".into(),
    ]
}

pub fn retrato(agora: u64) -> Retrato {
    Retrato {
        agora,
        conta: 0,
        view: 1,
        documento: 1,
        conexao: 1,
        epoca: 1,
        bloqueado: false,
        encerrando: false,
        conectado: true,
        conectado_em: agora,
        ultimo_estado_em: agora,
        jogador_conexao: Some("Ana".into()),
        jogador_pagina: Some("ana ".into()),
        ampliada: false,
        outra_automacao: false,
        toques: 0,
        preferencias: Preferencias {
            revisao: 1,
            entrada: true,
            entrada_de: Some("Ana".into()),
            alvo: 30,
            hora: 18,
            troca: false,
            escolha: false,
            lembrete: false,
            hora_lembrete: 16,
        },
        local: Some(lido(Local::Hunt { hunt: "rota-1".into() }, agora)),
        ativo: Some(lido(11, agora)),
        equipe: Some(Equipe { tamanho: 2, membros: vec![membro(11, 100.0, agora), membro(12, 100.0, agora)] }),
        escolha: None,
        relogio: Some(Desvio { desvio: 0, erro: 50 }),
        avaliacao: None,
        pagina: Some(Pagina {
            em: agora,
            origem: "https://pokeidle.io".into(),
            rota: "/app".into(),
            versao_jogo: Some(VERSAO.into()),
            toques: 0,
            modal: Some(Modal::Nenhuma),
            janela: None,
            confirmacao: Some(Confirmacao::Nenhuma),
            recompensa: Some(Recompensa::Nenhuma),
            botoes: Botoes {
                abrir_torre: Controle::Livre,
                fechar_modal: Controle::Livre,
                ir_centro: Controle::Livre,
                curar: Controle::Livre,
            },
            linhas: Some(vec![Linha { id: 11, botao: Controle::Livre }, Linha { id: 12, botao: Controle::Livre }]),
            painel: None,
        }),
        atraso_extra_ms: 0,
    }
}

type Gancho = Box<dyn FnMut(&mut Jogo, &Acao)>;

pub struct Jogo {
    pub r: Retrato,
    pub torre: Torre,
    pub reg: Registro,
    /// Efeitos na ordem: só o que foi autorizado e "executado".
    pub log: Vec<String>,
    pub ordens: Vec<Ordem>,
    pub recusas: Vec<&'static str>,
    pub tokens: u64,
    pub custo_por_dez: u64,
    pub estado: Option<EstadoEntrada>,
    pub selecionado: u32,
    pub disco_falha: bool,
    pub cura_funciona: bool,
    pub entra: bool,
    pub estado_vivo: bool,
    pub notas: Vec<(u64, f64)>,
    /// Entre a proposta e a autorização.
    pub antes: Option<Gancho>,
    /// Depois do efeito.
    pub depois: Option<Gancho>,
    serie: u64,
}

impl Jogo {
    pub fn novo() -> Self {
        Self::em(INICIO)
    }

    pub fn em(agora: u64) -> Self {
        Self {
            r: retrato(agora),
            torre: Torre::com_versoes(0, &[HOMOLOGADA]),
            reg: Registro::default(),
            log: vec![],
            ordens: vec![],
            recusas: vec![],
            tokens: 10,
            custo_por_dez: 1,
            estado: Some(EstadoEntrada::Livre),
            selecionado: 10,
            disco_falha: false,
            cura_funciona: true,
            entra: true,
            estado_vivo: true,
            notas: vec![],
            antes: None,
            depois: None,
            serie: 100,
        }
    }

    pub fn pagina(&mut self) -> &mut Pagina {
        self.r.pagina.as_mut().unwrap()
    }

    pub fn id(&mut self) -> u64 {
        self.serie += 1;
        self.serie
    }

    /// O tempo passa com o jogo falando e a página respondendo.
    pub fn avancar(&mut self, ms: u64) {
        self.r.agora += ms;
        if self.estado_vivo {
            self.r.ultimo_estado_em = self.r.agora;
        }
        if let Some(p) = &mut self.r.pagina {
            p.em = self.r.agora;
        }
    }

    pub fn local(&mut self, l: Local) {
        self.r.local = Some(lido(l, self.r.agora));
    }
    pub fn centro(&mut self) {
        self.local(Local::Centro);
    }
    pub fn na_torre(&mut self, andar: u32) {
        self.local(Local::Torre { subida: 1, andar: Some(andar) });
    }
    pub fn ativo(&mut self, id: u64) {
        self.r.ativo = Some(lido(id, self.r.agora));
    }
    pub fn hp(&mut self, id: u64, hp: Option<f64>) {
        let em = self.r.agora;
        for m in &mut self.r.equipe.as_mut().unwrap().membros {
            if m.id == id {
                m.hp = hp;
                m.hp_em = em;
            }
        }
    }
    pub fn curar_todos(&mut self) {
        for id in [11, 12] {
            self.hp(id, Some(100.0));
        }
    }
    pub fn pref(&mut self, f: impl FnOnce(&mut Preferencias)) {
        f(&mut self.r.preferencias);
        self.r.preferencias.revisao += 1;
    }
    /// Conexão nova: `welcome` com tudo dito agora.
    pub fn reconectar(&mut self, jogador: &str) {
        let agora = self.r.agora;
        let r = &mut self.r;
        r.conexao += 1;
        r.conectado = true;
        r.conectado_em = agora;
        r.ultimo_estado_em = agora;
        r.jogador_conexao = Some(jogador.into());
        r.jogador_pagina = Some(jogador.into());
        for em in [
            r.local.as_mut().map(|x| &mut x.em),
            r.ativo.as_mut().map(|x| &mut x.em),
        ]
        .into_iter()
        .flatten()
        {
            *em = agora;
        }
        self.curar_todos();
    }

    pub fn janela(&mut self, aberta_por: Option<u64>) {
        let id = self.id();
        let (estado, saldo) = (self.estado, Some(self.tokens));
        let andares = self.andares();
        let p = self.pagina();
        p.modal = Some(Modal::Torre);
        p.janela = Some(JanelaTorre { id, aberta_por, estado, saldo, andares, entrar: Controle::Livre });
    }

    pub fn andares(&self) -> Vec<Andar> {
        ALVOS
            .iter()
            .map(|a| {
                let custo = u64::from(*a) / 10 * self.custo_por_dez;
                let botao = if custo > self.tokens { Controle::Desabilitado } else { Controle::Livre };
                Andar { alvo: *a, custo: Some(custo), selecionado: *a == self.selecionado, botao }
            })
            .collect()
    }

    pub fn redesenhar(&mut self) {
        let (andares, saldo) = (self.andares(), Some(self.tokens));
        if let Some(j) = &mut self.pagina().janela {
            j.andares = andares;
            j.saldo = saldo;
        }
    }

    pub fn fechar(&mut self) {
        let p = self.pagina();
        p.modal = Some(Modal::Nenhuma);
        p.janela = None;
    }

    pub fn caixa(&mut self) -> &mut Caixa {
        match &mut self.pagina().confirmacao {
            Some(Confirmacao::Aberta { caixa }) => caixa,
            _ => panic!("sem caixa"),
        }
    }

    pub fn executar(&mut self, o: &Ordem) {
        match &o.acao {
            Acao::AbrirTorre => {
                self.log.push("abrir".into());
                self.janela(Some(o.id));
            }
            Acao::FecharTorre { .. } => {
                self.log.push("fechar".into());
                self.fechar();
            }
            Acao::IrAoCentro => {
                self.log.push("centro".into());
                self.r.agora += 1;
                self.r.ultimo_estado_em = self.r.agora;
                self.centro();
            }
            Acao::Curar => {
                self.log.push("curar".into());
                self.r.agora += 1;
                self.r.ultimo_estado_em = self.r.agora;
                if self.cura_funciona {
                    self.curar_todos();
                }
            }
            Acao::SelecionarAndar { alvo, .. } => {
                self.log.push(format!("andar {alvo}"));
                self.selecionado = *alvo;
                self.redesenhar();
            }
            Acao::ApertarEntrar { alvo, custo, saldo, .. } => {
                self.log.push("entrar".into());
                let id = self.id();
                let caixa = Caixa { id, criada_por: Some(o.id), textos: textos(*alvo, *custo, *saldo), sim: Controle::Livre };
                self.pagina().confirmacao = Some(Confirmacao::Aberta { caixa });
            }
            Acao::GravarTentativa { .. } | Acao::GravarFeita { .. } => {
                self.log.push(if matches!(o.acao, Acao::GravarFeita { .. }) { "feita" } else { "marca" }.into());
                if !self.disco_falha {
                    if let Ok(novo) = self.reg.com(&o.acao) {
                        self.reg = novo;
                    }
                }
            }
            Acao::GravarEnsaio { .. } => {
                self.log.push("ensaio".into());
                if !self.disco_falha {
                    if let Ok(novo) = self.reg.com(&o.acao) {
                        self.reg = novo;
                    }
                }
            }
            Acao::ApertarSim { alvo, custo, .. } => {
                self.log.push(format!("sim {alvo}"));
                self.pagina().confirmacao = Some(Confirmacao::Nenhuma);
                self.fechar();
                if self.entra {
                    self.tokens -= custo;
                    self.estado = Some(EstadoEntrada::EmCurso);
                    self.r.agora += 1;
                    self.r.ultimo_estado_em = self.r.agora;
                    self.na_torre(1);
                }
            }
            Acao::RecarregarNaHunt { hunt } => self.log.push(format!("recarga {hunt}")),
            Acao::AvaliarAndar { .. } => {
                self.log.push("avaliar".into());
                let notas = self.notas.iter().map(|(id, nota)| Nota { id: *id, nota: *nota, usavel: true }).collect();
                self.r.avaliacao = Some(Avaliacao { pedido: o.id, notas });
            }
            Acao::TrocarPokemon { alvo } => {
                self.log.push(format!("troca {alvo}"));
                self.r.agora += 1;
                self.r.ultimo_estado_em = self.r.agora;
                self.ativo(*alvo);
            }
            Acao::MarcarOpcao { op, alvo, .. } => {
                self.log.push(format!("marcar {op} {alvo:?}"));
                for x in &mut self.pagina().painel.as_mut().unwrap().opcoes {
                    x.selecionada = x.op == *op && x.alvo == *alvo;
                }
            }
            Acao::ConfirmarEscolha { op, alvo, .. } => {
                self.log.push(format!("ok {op} {alvo:?}"));
                self.r.escolha = None;
                let p = self.pagina();
                p.painel = None;
                p.recompensa = Some(Recompensa::Nenhuma);
            }
            Acao::Lembrar { jogador, certeza, .. } => self.log.push(format!("lembrar {jogador} {certeza}")),
        }
    }

    /// Um passo: propõe, reconfere, executa.
    pub fn passo(&mut self) {
        let Some(i) = self.torre.passo(Some(&self.r), &self.reg) else { return };
        let acao = i.acao().clone();
        self.avancar(1); // a autorização usa outra leitura
        if let Some(mut f) = self.antes.take() {
            f(self, &acao);
            if self.antes.is_none() {
                self.antes = Some(f);
            }
        }
        match self.torre.autorizar(i, &self.r, &self.reg) {
            Ok(o) => {
                self.executar(&o);
                self.ordens.push(o);
                if let Some(mut f) = self.depois.take() {
                    f(self, &acao);
                    if self.depois.is_none() {
                        self.depois = Some(f);
                    }
                }
            }
            Err(m) => self.recusas.push(m),
        }
    }

    /// A pessoa aperta o botão da tela, desenhada com a sessão de agora.
    pub fn pedir(&mut self, p: Pedido) -> Result<(), &'static str> {
        self.torre.passo(Some(&self.r), &self.reg);
        let vista = self.torre.sessao().ok_or("conta sem sessão")?.clone();
        self.torre.pedir(p, &vista, &self.r, &self.reg)
    }

    /// Outra pessoa liga a automática para ela mesma.
    pub fn ligar_para(&mut self, jogador: &str) {
        self.pref(|p| {
            p.entrada = true;
            p.entrada_de = Some(jogador.into());
        });
    }

    pub fn rodar(&mut self, ms: u64) {
        for _ in 0..ms / 250 {
            self.avancar(250);
            self.passo();
        }
    }

    pub fn conta(&self, prefixo: &str) -> usize {
        self.log.iter().filter(|x| x.starts_with(prefixo)).count()
    }
    /// Tira a marca "feita" do caminho de quem testa troca e escolha.
    pub fn dia_ja_feito(&mut self) {
        let a = Acao::GravarFeita { jogador: "ana".into(), dia: DIA.into() };
        self.reg = self.reg.com(&a).unwrap();
    }
    pub fn sim(&self) -> usize {
        self.conta("sim")
    }
    pub fn fase(&self) -> Fase {
        self.torre.fase()
    }
}

/// Roda `f` uma vez, quando a ação pedida for a de nome `nome`.
pub fn quando(nome: &'static str, f: impl FnOnce(&mut Jogo) + 'static) -> Option<Gancho> {
    let mut f = Some(f);
    Some(Box::new(move |j, a| {
        let este = format!("{a:?}").split([' ', '{']).next() == Some(nome);
        if este {
            if let Some(f) = f.take() {
                f(j);
            }
        }
    }))
}
