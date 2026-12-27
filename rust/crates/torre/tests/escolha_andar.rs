//! Escolha de vantagem por andar. Prefixos como em `entrada.rs`.
mod comum;
use comum::*;
use torre::retrato::*;

fn op(op: &str, alvo: Option<u64>, selecionada: bool) -> Opcao {
    Opcao { op: op.into(), alvo, selecionada, botao: Controle::Livre }
}

fn entrando(principal: u64) -> Jogo {
    let mut j = Jogo::novo();
    j.pref(|p| {
        p.entrada = false;
        p.escolha = true;
    });
    j.dia_ja_feito();
    j.ativo(principal);
    j.rodar(1_000);
    j.na_torre(1);
    j.rodar(1_000);
    j
}

fn abrir(j: &mut Jogo, andar: u32, tipo: TipoAndar) {
    j.na_torre(andar);
    let em = j.r.agora;
    j.r.escolha = Some(lido(EscolhaPendente { andar, tipo, ate: Some(em + 20_000) }, em));
    painel(j, andar, tipo);
}

fn painel(j: &mut Jogo, andar: u32, tipo: TipoAndar) {
    let opcoes = match tipo {
        TipoAndar::Chefe => vec![
            op("cura", None, true),
            op("aoe", Some(11), false),
            op("aoe", Some(12), false),
            op("reviver", Some(11), false),
            op("reviver", Some(12), false),
        ],
        TipoAndar::Comum => vec![op("dano", None, true), op("defesa", None, false)],
    };
    let id = j.id();
    let p = j.pagina();
    p.recompensa = Some(Recompensa::Escolha);
    p.painel = Some(Painel { id, andar: Some(andar), tipo: Some(tipo), segundos: Some(20), tocado: false, opcoes, ok: Controle::Livre });
}

fn rodar(j: &mut Jogo, ms: u64) {
    for _ in 0..ms / 250 {
        j.avancar(250);
        let falta = j.r.escolha.as_ref().and_then(|e| e.valor.ate).map(|a| a.saturating_sub(j.r.agora).div_ceil(1000));
        if let (Some(f), Some(p)) = (falta, &mut j.pagina().painel) {
            if p.segundos.is_some() {
                p.segundos = Some(f);
            }
        }
        j.passo();
    }
}

/// No chefe com 11 e 12 vivos e sem AoE: a política quer AoE no principal.
fn chefe() -> Jogo {
    let mut j = entrando(12);
    abrir(&mut j, 10, TipoAndar::Chefe);
    j
}

fn abstem(nome: &str, mut j: Jogo) -> Jogo {
    rodar(&mut j, 25_000);
    assert_eq!(j.conta("ok"), 0, "{nome}: {:?}", j.log);
    j
}

#[test]
fn positivo_marca_confere_e_confirma() {
    let mut j = chefe();
    rodar(&mut j, 1_750);
    assert!(j.log.is_empty(), "espera um pouco antes");
    rodar(&mut j, 2_000);
    assert_eq!(j.log, ["marcar aoe Some(12)", "ok aoe Some(12)"]);
    // Andar comum: o padrão já é a decisão; e com vida baixa, defesa.
    let mut j = entrando(11);
    abrir(&mut j, 11, TipoAndar::Comum);
    rodar(&mut j, 5_000);
    assert_eq!(j.log, ["ok dano None"]);
    j.log.clear();
    j.hp(11, Some(10.0));
    j.hp(12, Some(20.0));
    abrir(&mut j, 12, TipoAndar::Comum);
    rodar(&mut j, 5_000);
    assert_eq!(j.log, ["marcar defesa None", "ok defesa None"]);
}

#[test]
fn espera_sorteada_entra_por_parametro() {
    let mut j = entrando(12);
    j.r.atraso_extra_ms = 9_999; // limitado a 2 s
    abrir(&mut j, 10, TipoAndar::Chefe);
    rodar(&mut j, 3_750);
    assert!(j.log.is_empty());
    rodar(&mut j, 1_000);
    assert_eq!(j.conta("ok"), 1);
}

#[test]
fn a06_bloquear_desligar_ou_cair_antes_ou_depois_de_marcar() {
    type Muda = fn(&mut Jogo);
    let casos: [(&str, Muda); 8] = [
        ("bloquear", |j| j.r.bloqueado = true),
        ("bloqueio curto", |j| j.r.epoca += 1),
        ("desligar", |j| j.pref(|p| p.escolha = false)),
        ("desligar e religar", |j| j.pref(|_| ())),
        ("desconectar", |j| j.r.conectado = false),
        ("reconectar", |j| j.reconectar("Ana")),
        ("toque no app", |j| j.r.toques += 1),
        ("toque na página", |j| j.pagina().toques += 1),
    ];
    for (nome, muda) in casos {
        let mut j = chefe();
        j.antes = quando("MarcarOpcao", muda);
        assert!(abstem(nome, j).log.is_empty(), "{nome}");
        let mut j = chefe();
        j.antes = quando("ConfirmarEscolha", muda);
        abstem(nome, j);
    }
}

#[test]
fn a12_conteudo_que_muda_nos_mesmos_nos_nao_recebe_ok() {
    type Muda = fn(&mut Painel);
    let casos: [(&str, Muda); 11] = [
        ("andar", |p| p.andar = Some(11)),
        ("andar ilegível", |p| p.andar = None),
        ("tipo", |p| p.tipo = Some(TipoAndar::Comum)),
        ("prazo", |p| p.segundos = Some(3)),
        ("prazo ilegível", |p| p.segundos = None),
        ("identidade", |p| p.id += 1),
        ("alvo repetido", |p| p.opcoes.push(op("aoe", Some(12), false))),
        ("outra seleção", |p| {
            p.opcoes.iter_mut().for_each(|o| o.selecionada = o.op == "aoe" && o.alvo == Some(11));
        }),
        ("duas seleções", |p| p.opcoes[0].selecionada = true),
        ("tocado", |p| p.tocado = true),
        ("ok coberto", |p| p.ok = Controle::Coberto),
    ];
    for (nome, muda) in casos {
        for depois in [true, false] {
            let mut j = chefe();
            if depois {
                j.depois = quando("MarcarOpcao", move |j| muda(j.pagina().painel.as_mut().unwrap()));
            } else {
                j.antes = quando("ConfirmarEscolha", move |j| muda(j.pagina().painel.as_mut().unwrap()));
            }
            let mut j = j;
            for _ in 0..80 {
                j.avancar(250); // sem corrigir o contador do painel
                let falta = j.r.escolha.as_ref().unwrap().valor.ate.unwrap().saturating_sub(j.r.agora).div_ceil(1000);
                if !nome.starts_with("prazo") || j.conta("marcar") == 0 {
                    j.pagina().painel.as_mut().unwrap().segundos = Some(falta);
                }
                j.passo();
            }
            assert_eq!((j.conta("marcar"), j.conta("ok")), (1, 0), "{nome} (depois: {depois}): {:?}", j.log);
        }
    }
}

#[test]
fn a13_tentativa_de_aoe_nao_vira_selo() {
    let mut j = chefe();
    j.r.equipe.as_mut().unwrap().membros[0].tem_aoe = Some(true);
    rodar(&mut j, 5_000);
    assert_eq!(j.conta("ok aoe Some(12)"), 1);
    // O jogo continua dizendo que o 12 não tem: abstém, não supõe cobertura.
    j.log.clear();
    abrir(&mut j, 20, TipoAndar::Chefe);
    let mut j = abstem("conflito", j);
    assert!(j.log.is_empty());
    // O selo apareceu: volta a decidir (todos com AoE → cura).
    j.r.equipe.as_mut().unwrap().membros[1].tem_aoe = Some(true);
    abrir(&mut j, 30, TipoAndar::Chefe);
    rodar(&mut j, 5_000);
    assert_eq!(j.log, ["ok cura None"]);
}

#[test]
fn a13_aoe_desconhecido_deixa_o_padrao() {
    let mut j = chefe();
    j.r.equipe.as_mut().unwrap().membros[0].tem_aoe = None;
    assert!(abstem("desconhecido", j).log.is_empty());
}

#[test]
fn a15_painel_que_surge_tarde_ou_e_substituido() {
    // Tarde: age normalmente, sem depender de observador instalado antes.
    let mut j = chefe();
    let guardado = j.pagina().painel.take();
    j.pagina().recompensa = Some(Recompensa::Nenhuma);
    rodar(&mut j, 5_000);
    assert!(j.log.is_empty());
    j.pagina().painel = guardado;
    j.pagina().recompensa = Some(Recompensa::Escolha);
    rodar(&mut j, 5_000);
    assert_eq!(j.conta("ok"), 1);
    // Substituído durante a espera: não age no novo com dados do velho.
    let mut j = chefe();
    rodar(&mut j, 1_000);
    painel(&mut j, 10, TipoAndar::Chefe);
    assert!(abstem("substituído", j).log.is_empty());
}

#[test]
fn prazo_curto_ou_relogio_sem_calibracao() {
    let mut j = chefe();
    j.r.relogio = None;
    assert!(abstem("sem relógio", j).log.is_empty());
    let mut j = chefe();
    j.r.relogio = Some(Desvio { desvio: 0, erro: 18_000 });
    assert!(abstem("erro grande", j).log.is_empty());
    let mut j = chefe();
    j.r.relogio = Some(Desvio { desvio: i64::MIN, erro: u64::MAX });
    assert!(abstem("relógio absurdo", j).log.is_empty());
    let mut j = chefe();
    j.r.escolha.as_mut().unwrap().valor.ate = None;
    assert!(abstem("sem prazo", j).log.is_empty());
}

#[test]
fn sem_ter_visto_a_entrada_nao_escolhe() {
    let mut j = Jogo::novo();
    j.pref(|p| {
        p.entrada = false;
        p.escolha = true;
    });
    j.na_torre(9);
    j.rodar(1_000);
    abrir(&mut j, 10, TipoAndar::Chefe);
    assert!(abstem("subida em curso", j).log.is_empty());
}

#[test]
fn equipe_sem_prova_ou_decisao_que_muda() {
    let mut j = chefe();
    j.hp(11, None);
    assert!(abstem("hp ilegível", j).log.is_empty());
    let mut j = chefe();
    j.antes = quando("ConfirmarEscolha", |j| {
        j.hp(12, Some(0.0));
    });
    abstem("o alvo caiu", j);
}

#[test]
fn uma_escolha_por_andar_mesmo_que_o_painel_insista() {
    let mut j = chefe();
    j.depois = quando("ConfirmarEscolha", |j| abrir(j, 10, TipoAndar::Chefe));
    rodar(&mut j, 25_000);
    assert_eq!(j.conta("ok"), 1);
}

#[test]
fn tela_ou_decisao_diferente_antes_de_marcar_abstem() {
    type Muda = fn(&mut Jogo);
    let casos: [(&str, Muda); 4] = [
        ("a decisão passou para outro alvo", |j| j.r.equipe.as_mut().unwrap().membros[1].tem_aoe = Some(true)),
        ("a seleção inicial não é o padrão", |j| {
            let o = &mut j.pagina().painel.as_mut().unwrap().opcoes;
            (o[0].selecionada, o[1].selecionada) = (false, true);
        }),
        ("alvo coberto", |j| j.pagina().painel.as_mut().unwrap().opcoes[2].botao = Controle::Coberto),
        ("outra automação", |j| j.r.outra_automacao = true),
    ];
    for (nome, muda) in casos {
        let mut j = chefe();
        j.antes = quando("MarcarOpcao", muda);
        assert!(abstem(nome, j).log.is_empty(), "{nome}");
    }
}
