//! Paridade com `src/hunt-v2.js` (com executor e leitor juntos) e a recusa sem consentimento.
mod comum;
use comum::*;
use jogo::hunt_v2::*;
use serde_json::{json, Value};

fn f() -> Value {
    fixture(include_str!("fixtures/hunt_v2.json"))
}

#[test]
fn roteiros_e_sorteios_iguais_ao_js() {
    let f = f();
    let total = repetir(&f["roteiros"], criar, passo, colher) + repetir(&f["sorteados"], criar, passo, colher);
    assert!(total > 5000, "{total}");
}

#[test]
fn comando_carregar_e_padroes_iguais_ao_js() {
    let f = f();
    assert!(igual(&padroes(), &f["padroes"]));
    for c in f["comandos"].as_array().unwrap() {
        assert_eq!(c["ok"], comando(&c["v"]), "{}", c["v"]);
    }
    for c in f["cargas"].as_array().unwrap() {
        let r = Value::Array(carregar(&c["v"]));
        assert!(igual(&r, &c["linhas"]), "{}\nrust {r}\njs   {}", c["v"], c["linhas"]);
    }
}

/// Diferença proposital: no JS o motor aceita "trocar" de quem chamar; só o main.js pergunta.
#[test]
fn trocar_sem_consentimento_da_propria_conta_e_recusado() {
    let mut a = criar(&json!({ "contas": [{}, {}], "motor": true }));
    let mut trocar = padroes();
    trocar["sugerirHunt"] = true.into();
    let sugerir = trocar.clone();
    trocar["modo"] = "trocar".into();
    let da_outra = a.motor.abrir_caixa(1).map(Caixa::permitir);
    for prova in [None, da_outra] {
        assert!(a.motor.configurar(&mut a.m, 0, &trocar, prova).is_err());
        assert_eq!(a.motor.preferencia(0).unwrap()["modo"], "sugerir");
        assert_eq!(a.motor.preferencia(0).unwrap()["sugerirHunt"], false);
        assert!(a.m.log.is_empty(), "nada pode ser gravado");
    }
    assert!(a.motor.configurar(&mut a.m, 0, &sugerir, None).is_ok(), "sugerir não troca de hunt");
    let prova = a.motor.abrir_caixa(0).map(Caixa::permitir);
    assert!(a.motor.configurar(&mut a.m, 0, &trocar, prova).is_ok());
    // O que foi gravado volta sem consentimento depois de reabrir.
    assert_eq!(a.m.log.last().unwrap()[1][0]["pref"]["modo"], "trocar");
    assert_eq!(carregar(&a.m.log.last().unwrap()[1])[0]["pref"]["modo"], "sugerir");
    assert!(a.motor.configurar(&mut a.m, 9, &sugerir, None).is_err());
}

/// Trinta segundos depois, lê a `/hunt` e a página indica outra hunt.
fn ler(a: &mut Caca) {
    passo(a, &json!({ "op": "tempo", "ms": 30_000 }));
    passo(a, &json!({ "op": "tique", "id": 0 }));
    let resta = 5000 - (a.m.at - INICIO) / 1000;
    passo(a, &json!({ "op": "responder", "valor": {
        "evento": { "texto": "Evento! +500% XP", "tempo": format!("{}:{:02}:{:02}", resta / 3600, resta / 60 % 60, resta % 60) },
        "ranking": [{ "regiao": "outland-1", "slug": "ilha", "liberada": 1, "inviavel": 0, "nivel": 1, "xpH": 12, "abatesH": 10 }]
    } }));
}

fn na_hunt() -> Caca {
    criar(&json!({ "contas": [{ "place": "hunt", "slug": "rota" }], "motor": true, "trocaPelaPreferencia": true }))
}

fn navegou(a: &Caca) -> bool {
    a.m.log.iter().any(|x| x[0] == "navegar")
}

fn pref(sugerir: bool, modo: &str) -> Value {
    let mut p = padroes();
    p["sugerirHunt"] = sugerir.into();
    p["modo"] = modo.into();
    p
}

/// O arquivo gravado guarda "trocar"; entregue direto ao motor, não pode valer como consentimento.
#[test]
fn linhas_cruas_nao_trazem_consentimento() {
    let mut a = na_hunt();
    // Controle: com consentimento, as mesmas leituras trocam de hunt.
    passo(&mut a, &json!({ "op": "configurar", "id": 0, "pref": pref(true, "trocar") }));
    let gravadas = a.motor.linhas().to_vec();
    ler(&mut a);
    ler(&mut a);
    assert!(navegou(&a), "controle");

    let mut a = na_hunt();
    assert_eq!(gravadas[0]["pref"]["modo"], "trocar");
    a.motor = Motor::novo(gravadas);
    assert!(a.motor.linhas().iter().all(|l| l["pref"]["modo"] == "sugerir"));
    assert_eq!(a.motor.preferencia(0).unwrap()["sugerirHunt"], true, "o resto da preferência fica");
    for _ in 0..4 {
        ler(&mut a);
    }
    assert!(!navegou(&a));
    // Linhas estragadas viram o padrão, sem derrubar o motor.
    let a = Motor::novo(vec![Value::Null, json!({ "pref": { "modo": "trocar" } })]);
    assert!(a.linhas().iter().all(|l| l["pref"] == padroes()));
}

/// O original devolve a preferência antiga e segue trocando de hunt; a fixture prova.
#[test]
fn desligar_vale_mesmo_com_o_disco_falhando() {
    assert_eq!(recusar(&f()["divergencias"], criar, passo, |a| colher(a).0), 1);
    for (sugerir, modo) in [(true, "sugerir"), (false, "sugerir"), (false, "trocar")] {
        let mut a = na_hunt();
        passo(&mut a, &json!({ "op": "configurar", "id": 0, "pref": pref(true, "trocar") }));
        ler(&mut a);
        passo(&mut a, &json!({ "op": "disco", "ok": false }));
        let r = passo(&mut a, &json!({ "op": "configurar", "id": 0, "pref": pref(sugerir, modo) }));
        assert_eq!(r, "ERRO", "a falha continua sendo devolvida");
        assert_eq!(a.motor.preferencia(0).unwrap(), &pref(sugerir, "sugerir"));
        for ok in [false, true] {
            passo(&mut a, &json!({ "op": "disco", "ok": ok }));
            ler(&mut a);
            ler(&mut a);
        }
        assert!(!navegou(&a), "{sugerir} {modo}");
    }
}

/// Só retirar vale sem o disco. Ligar, ou mudar outro campo, continua exigindo a gravação.
#[test]
fn ligar_com_o_disco_falhando_nao_liga() {
    let mut a = na_hunt();
    passo(&mut a, &json!({ "op": "disco", "ok": false }));
    assert_eq!(passo(&mut a, &json!({ "op": "configurar", "id": 0, "pref": pref(true, "trocar") })), "ERRO");
    assert_eq!(a.motor.preferencia(0).unwrap(), &padroes());
    let mut outra = pref(true, "sugerir");
    outra["carencia"] = 120.into();
    assert_eq!(passo(&mut a, &json!({ "op": "configurar", "id": 0, "pref": outra })), "ERRO");
    assert_eq!(a.motor.preferencia(0).unwrap(), &padroes());
}

/// É o que a tela manda ao desmarcar as sugestões com a troca ligada; o `main.js` recusa e a troca continua.
#[test]
fn desligar_as_sugestoes_retira_a_troca_sem_pedir_consentimento() {
    let mut a = na_hunt();
    passo(&mut a, &json!({ "op": "configurar", "id": 0, "pref": pref(true, "trocar") }));
    ler(&mut a);
    assert_eq!(a.motor.configurar(&mut a.m, 0, &pref(false, "trocar"), None), Ok(()));
    assert_eq!(a.motor.preferencia(0).unwrap(), &pref(false, "sugerir"));
    // Religar só as sugestões não traz a troca de volta.
    assert_eq!(a.motor.configurar(&mut a.m, 0, &pref(true, "sugerir"), None), Ok(()));
    for _ in 0..3 {
        ler(&mut a);
    }
    assert!(!navegou(&a));
}

/// O consentimento vale para a preferência que estava na tela quando a caixa abriu.
#[test]
fn consentimento_velho_nao_vale() {
    let trocar = pref(true, "trocar");
    let mudancas: [fn(&mut Caca); 4] = [
        |a| a.motor.revogar_troca(0),
        |a| a.motor.configurar(&mut a.m, 0, &pref(true, "sugerir"), None).unwrap(),
        // Outra caixa confirmada antes: a primeira perde a validade.
        |a| {
            let c = a.motor.abrir_caixa(0).map(Caixa::permitir);
            a.motor.configurar(&mut a.m, 0, &pref(true, "trocar"), c).unwrap();
            a.motor.revogar_troca(0);
        },
        // Desligou, o disco falhou, e a caixa era de antes de desligar.
        |a| {
            let c = a.motor.abrir_caixa(0).map(Caixa::permitir);
            a.motor.configurar(&mut a.m, 0, &pref(true, "trocar"), c).unwrap();
            passo(a, &json!({ "op": "disco", "ok": false }));
            a.motor.configurar(&mut a.m, 0, &pref(true, "sugerir"), None).unwrap_err();
            passo(a, &json!({ "op": "disco", "ok": true }));
        },
    ];
    for mudar in mudancas {
        let mut a = na_hunt();
        a.motor.configurar(&mut a.m, 0, &pref(true, "sugerir"), None).unwrap();
        let velho = a.motor.abrir_caixa(0).map(Caixa::permitir);
        mudar(&mut a);
        assert!(a.motor.configurar(&mut a.m, 0, &trocar, velho).is_err());
        assert_eq!(a.motor.preferencia(0).unwrap()["modo"], "sugerir");
    }
    // Caixa aberta com a troca já ligada (mudando outro campo), e a pessoa desliga com o disco falhando.
    let mut a = na_hunt();
    let c = a.motor.abrir_caixa(0).map(Caixa::permitir);
    a.motor.configurar(&mut a.m, 0, &trocar, c).unwrap();
    let velho = a.motor.abrir_caixa(0).map(Caixa::permitir);
    passo(&mut a, &json!({ "op": "disco", "ok": false }));
    a.motor.configurar(&mut a.m, 0, &pref(true, "sugerir"), None).unwrap_err();
    passo(&mut a, &json!({ "op": "disco", "ok": true }));
    assert!(a.motor.configurar(&mut a.m, 0, &trocar, velho).is_err());

    // Leitura interrompida com a caixa aberta (a cada 30 s fora da hunt) não derruba a resposta da pessoa.
    let mut a = na_hunt();
    let caixa = a.motor.abrir_caixa(0);
    a.motor.interromper(0);
    assert!(a.motor.configurar(&mut a.m, 0, &trocar, caixa.map(Caixa::permitir)).is_ok());
    assert!(a.motor.abrir_caixa(9).is_none());
}

/// A autorização pertence ao motor que abriu a caixa. Outro motor, mesmo recriado com as linhas do
/// primeiro e para a mesma conta e página, recusa sem gravar e não troca de hunt.
#[test]
fn autorizacao_de_outro_motor_nao_vale() {
    let trocar = pref(true, "trocar");
    let consentir = |a: &mut Caca| {
        let c = a.motor.abrir_caixa(0).map(Caixa::permitir);
        a.motor.configurar(&mut a.m, 0, &pref(true, "trocar"), c).unwrap();
    };
    let nada: fn(&mut Caca) = |_| {};
    let revogar: fn(&mut Caca) = |a| a.motor.revogar_troca(0);
    // (nome, antes de abrir a caixa, com ela aberta, no motor novo). `antes` e `novo` iguais deixam os
    // dois motores com a mesma história.
    let casos: [(&str, fn(&mut Caca), fn(&mut Caca), fn(&mut Caca)); 5] = [
        ("revogada e recriado", nada, revogar, nada),
        ("só recriado", nada, nada, nada),
        ("recriado e revogado", nada, nada, revogar),
        ("mesma história nos dois", revogar, nada, revogar),
        ("revogada nos dois", revogar, revogar, revogar),
    ];
    for (nome, antes, aberta, novo) in casos {
        for clicou_antes in [true, false] {
            let mut a = na_hunt();
            antes(&mut a);
            let caixa = a.motor.abrir_caixa(0).unwrap();
            let (mut caixa, mut velho) = (Some(caixa), None);
            if clicou_antes {
                velho = caixa.take().map(Caixa::permitir);
            }
            aberta(&mut a);
            // O motor antigo deixa de existir antes de o consentimento ser entregue.
            a.motor = Motor::novo(a.motor.linhas().to_vec());
            novo(&mut a);
            let velho = velho.or_else(|| caixa.map(Caixa::permitir));
            a.m.log.clear();
            assert!(a.motor.configurar(&mut a.m, 0, &trocar, velho).is_err(), "{nome}");
            assert!(a.m.log.is_empty(), "{nome}: gravou {:?}", a.m.log);
            assert_eq!(a.motor.preferencia(0).unwrap()["modo"], "sugerir", "{nome}");
            a.motor.configurar(&mut a.m, 0, &pref(true, "sugerir"), None).unwrap();
            for _ in 0..3 {
                ler(&mut a);
            }
            assert!(!navegou(&a), "{nome}");
            // Controle: a autorização do próprio motor vale, e as mesmas leituras trocam de hunt.
            consentir(&mut a);
            ler(&mut a);
            ler(&mut a);
            assert!(navegou(&a), "{nome}: controle");
        }
    }
    // Dois motores vivos ao mesmo tempo, nos dois sentidos.
    let (mut a, mut b) = (na_hunt(), na_hunt());
    let (de_a, de_b) = (a.motor.abrir_caixa(0).map(Caixa::permitir), b.motor.abrir_caixa(0).map(Caixa::permitir));
    assert!(a.motor.configurar(&mut a.m, 0, &trocar, de_b).is_err());
    assert!(b.motor.configurar(&mut b.m, 0, &trocar, de_a).is_err());
    assert!(a.m.log.is_empty() && b.m.log.is_empty());
}
