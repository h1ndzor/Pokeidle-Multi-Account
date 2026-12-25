mod comum;
use comum::*;
use registro::js::Js;
use std::sync::mpsc;
use std::time::{Duration, Instant};
use suporte::session_flush::{Gravacao, Passo, PRAZO_MS, TENTATIVAS};

#[test]
fn mesmas_rodadas_e_mesmo_fim_do_js() {
    let f = Js::parse(include_str!("fixtures/session_flush.json")).unwrap();
    for (n, c) in casos(&f, "casos").iter().enumerate() {
        let contas = casos_vazios(c, "contas");
        let mut feitas = vec![0usize; contas.len()];
        let mut chamadas = Vec::new();
        // (instante, resposta depois do prazo no empate, rodada, conta, ok)
        let mut fila: Vec<(f64, u32, usize, bool)> = Vec::new();
        let mut agora = 0.0;
        let mut g = Gravacao::new(contas.len(), num(c, "attempts"), num(c, "timeoutMs"));
        let mut passo = Some(g.comecar(agora));
        let mut vence = f64::INFINITY;
        let fim = loop {
            match passo.take() {
                Some(Passo::Fim { failed, tried }) => break (failed, tried),
                Some(Passo::Gravar { rodada, contas: quais, ate }) => {
                    vence = ate;
                    for i in quais {
                        chamadas.push(Js::Arr(vec![agora.into(), (i as f64).into()]));
                        let roteiro = contas[i].as_arr().unwrap();
                        let p = &roteiro[feitas[i].min(roteiro.len() - 1)];
                        feitas[i] += 1;
                        if let Some(apos) = p.get("apos").and_then(Js::as_num) {
                            fila.push((agora + apos, rodada, i, p.get("ok") == Some(&Js::Bool(true))));
                        }
                    }
                }
                None => {}
            }
            fila.sort_by(|a, b| a.0.total_cmp(&b.0));
            if fila.first().is_some_and(|e| e.0 < vence) {
                let (em, rodada, conta, ok) = fila.remove(0);
                agora = em;
                passo = g.respondeu(rodada, conta, ok, agora);
            } else {
                agora = vence;
                passo = g.relogio(agora);
            }
        };
        let js = c.get("fim").unwrap();
        assert_eq!((fim.0 as f64, f64::from(fim.1), agora), (num(js, "failed"), num(js, "tried"), num(js, "em")), "caso {n}: {c:?}");
        assert_eq!(chamadas, c.get("chamadas").unwrap().as_arr().unwrap(), "caso {n}");
    }
}

fn casos_vazios<'a>(c: &'a Js, nome: &str) -> &'a [Js] {
    c.get(nome).and_then(Js::as_arr).unwrap()
}

#[test]
fn resposta_repetida_atrasada_ou_de_conta_estranha_nao_muda_nada() {
    let mut g = Gravacao::new(2, TENTATIVAS, 10.0);
    assert_eq!(g.comecar(0.0), Passo::Gravar { rodada: 1, contas: vec![0, 1], ate: 10.0 });
    assert_eq!(g.respondeu(1, 0, false, 1.0), None);
    assert_eq!(g.respondeu(1, 0, true, 2.0), None, "a primeira resposta vale");
    assert_eq!(g.respondeu(1, 9, true, 2.0), None);
    assert_eq!(g.respondeu(1, 1, true, 10.0), Some(Passo::Gravar { rodada: 2, contas: vec![0, 1], ate: 20.0 }), "no prazo já é tarde");
    assert_eq!(g.respondeu(1, 0, true, 11.0), None, "resposta da rodada anterior");
    assert_eq!(g.relogio(20.0), Some(Passo::Fim { failed: 2, tried: 2 }));
    assert_eq!(g.relogio(30.0), None);
}

/// Com threads e relógio de verdade: uma gravação presa não segura o fechamento.
#[test]
fn gravacao_presa_nao_segura_o_fim() {
    let inicio = Instant::now();
    let ms = || inicio.elapsed().as_secs_f64() * 1000.0;
    let (envia, recebe) = mpsc::channel();
    let mut g = Gravacao::new(2, 2.0, 40.0);
    let mut passo = Some(g.comecar(ms()));
    let mut ate = 0.0;
    let fim = loop {
        match passo.take() {
            Some(Passo::Fim { failed, tried }) => break (failed, tried),
            Some(Passo::Gravar { rodada, contas, ate: novo }) => {
                ate = novo;
                for c in contas {
                    let envia = envia.clone();
                    std::thread::spawn(move || {
                        if c == 1 {
                            std::thread::sleep(Duration::from_secs(3));
                        }
                        let _ = envia.send((rodada, c, true));
                    });
                }
            }
            None => {}
        }
        passo = match recebe.recv_timeout(Duration::from_secs_f64((ate - ms()).max(0.0) / 1000.0)) {
            Ok((rodada, c, ok)) => g.respondeu(rodada, c, ok, ms()),
            Err(_) => g.relogio(ms()),
        };
    };
    assert_eq!(fim.1, 2);
    assert!(fim.0 >= 1, "a conta presa continua sem gravar");
    assert!(ms() < 2500.0, "não esperou a gravação presa");
    assert_eq!((TENTATIVAS, PRAZO_MS), (2.0, 10_000.0));
}
