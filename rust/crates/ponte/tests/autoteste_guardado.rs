// A conferência do isolamento entre contas da CI do Windows (rust/app/src/guardado.rs), aqui fora do Windows. Os casos
// "da CI" são o que a execução 52447047214 (674fa58) leu nas páginas das contas 2 e 3 na segunda abertura.
#[path = "../../../app/src/guardado.rs"]
mod guardado;

use guardado::{so_o_dela, Rastro, NA_GRAVACAO, NO_RELER};
use serde_json::{json, Value};

fn lido(conta: usize, local: &str) -> Value {
    let valor = format!("valor-da-conta-{conta}");
    json!({ "banco": valor, "cookie": format!("conta={valor}"), "local": local })
}

fn aceita(conta: usize, local: &str, rastros: &[Rastro]) -> bool {
    so_o_dela(&lido(conta, local), &format!("valor-da-conta-{conta}"), rastros).is_ok()
}

/// A regra de 674fa58 (autoteste.rs, so_o_dela): só a chave "conta", em qualquer abertura.
fn regra_de_674fa58(conta: usize, local: &str) -> bool {
    local == format!("conta,valor-da-conta-{conta}")
}

#[test]
fn na_segunda_abertura_aceita_o_que_a_ci_leu_e_a_regra_antiga_recusava() {
    let da_ci = [(2, "conta,valor-da-conta-2&rastro-hunt,2"), (3, "conta,valor-da-conta-3&rastro-hunt,1&rastro-sniper,2")];
    for (conta, local) in da_ci {
        assert!(!regra_de_674fa58(conta, local), "a regra antiga recusava a conta {conta}: é a falha da CI");
        assert!(aceita(conta, local, NO_RELER[conta - 1]), "conta {conta}: {local}");
        // Na gravação, os mesmos rastros reprovam: lá as conferências rodam antes da /hunt.
        assert!(!aceita(conta, local, NA_GRAVACAO[conta - 1]), "conta {conta} na gravação");
    }
    // A conta 1 nunca teve extensão; a conta 4 teve a /hunt na gravação (as vezes variam).
    assert!(aceita(1, "conta,valor-da-conta-1", NO_RELER[0]));
    assert!(aceita(4, "conta,valor-da-conta-4&rastro-hunt,7", NO_RELER[3]));
    assert!(aceita(4, "rastro-hunt,1&conta,valor-da-conta-4", NO_RELER[3]), "a ordem do localStorage não importa");
    // Na gravação, sem rastro nenhum, como antes.
    for conta in 1..=4 {
        assert!(aceita(conta, &format!("conta,valor-da-conta-{conta}"), NA_GRAVACAO[conta - 1]));
    }
}

#[test]
fn extensao_onde_nao_foi_ligada_ou_dados_de_outra_conta_reprovam() {
    let recusados: [(usize, &str, &str); 17] = [
        (1, "conta,valor-da-conta-1&rastro-hunt,1", "a /hunt na conta 1, onde nunca foi ligada"),
        (2, "conta,valor-da-conta-2&rastro-hunt,2&rastro-sniper,1", "o Sniper na conta 2"),
        (4, "conta,valor-da-conta-4&rastro-hunt,3&rastro-sniper,1", "o Sniper na conta 4"),
        (3, "conta,valor-da-conta-3&rastro-hunt,1&rastro-sniper,3", "o Sniper rodou uma 3ª vez na conta 3 (o app o deixou rodar)"),
        (3, "conta,valor-da-conta-3&rastro-hunt,1&rastro-sniper,1", "o Sniper só uma vez na conta 3"),
        (3, "conta,valor-da-conta-3&rastro-hunt,1", "sem o rastro do Sniper que o teste pôs na conta 3"),
        (3, "conta,valor-da-conta-3&rastro-sniper,2", "a /hunt não rodou na conta 3"),
        (2, "conta,valor-da-conta-2", "a /hunt não rodou na conta 2"),
        (2, "conta,valor-da-conta-2&rastro-hunt,0", "rastro zerado"),
        (2, "conta,valor-da-conta-2&rastro-hunt,x", "rastro que não é número"),
        (2, "conta,valor-da-conta-2&rastro-hunt,2&rastro-disfarcado,1", "o Sniper disfarçado de /hunt"),
        (4, "conta,valor-da-conta-4&rastro-hunt,2&rastro-disfarce,1", "o Sniper na pasta da /hunt"),
        (2, "conta,valor-da-conta-1&rastro-hunt,2", "o valor da conta 1 na conta 2"),
        (2, "conta,valor-da-conta-2&rastro-hunt,2&nick,leitor2", "a leitura deixou o nick na página"),
        (2, "conta,valor-da-conta-2&rastro-hunt,2&rastro-hunt,2", "chave repetida"),
        (1, "", "sem o valor da conta"),
        (1, "conta", "localStorage ilegível"),
    ];
    for (conta, local, porque) in recusados {
        let r = so_o_dela(&lido(conta, local), &format!("valor-da-conta-{conta}"), NO_RELER[conta - 1]);
        assert!(r.is_err(), "{porque}: {local}");
    }
    // Cookie e banco continuam exigidos, com ou sem rastros.
    let mut outro = lido(2, "conta,valor-da-conta-2&rastro-hunt,2");
    outro["cookie"] = "conta=valor-da-conta-1".into();
    assert!(so_o_dela(&outro, "valor-da-conta-2", NO_RELER[1]).is_err());
    let mut outro = lido(3, "conta,valor-da-conta-3&rastro-hunt,1&rastro-sniper,2");
    outro["banco"] = "valor-da-conta-4".into();
    assert!(so_o_dela(&outro, "valor-da-conta-3", NO_RELER[2]).is_err());
}

#[test]
fn a_tabela_diz_onde_cada_extensao_rodou() {
    // Só a conta 1 sem nada; o Sniper (de mentira, posto pelo próprio teste) só na conta 3, exatamente 2 vezes.
    assert!(NO_RELER[0].is_empty());
    for (i, r) in NO_RELER.iter().enumerate().skip(1) {
        assert!(r.iter().any(|(q, _)| *q == "hunt"), "conta {}", i + 1);
    }
    let com_sniper: Vec<usize> = (0..4).filter(|i| NO_RELER[*i].iter().any(|(q, _)| *q == "sniper")).collect();
    assert_eq!(com_sniper, [2]);
    assert!(NO_RELER[2].contains(&("sniper", Some(2))));
    assert!(NA_GRAVACAO.iter().all(|r| r.is_empty()));
}
