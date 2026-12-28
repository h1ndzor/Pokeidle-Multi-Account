//! Senha do app com disco e scrypt de verdade. Os registros de `senha.json` foram gravados pelo `src/password-lock.js` real.
//! Todas as senhas são inventadas.
mod apoio;
use apoio::App;
use ponte::avisador::Notificacao;
use ponte::catalogo::{FALTAM, FUNCIONAM};
use ponte::celular::RespostaLeitura;
use ponte::nucleo::{Efeito, Escolha};
use ponte::telas::Tela;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::atomic::Ordering;

const SENHA: &str = "ficticia-SECRETA-1";
const OUTRA: &str = "ficticia-SECRETA-2";
const TRAVADO: &str = "Aplicativo bloqueado.";

fn arquivo(a: &App) -> PathBuf {
    a.pasta.join("password-lock.json")
}
fn guardado(a: &App) -> Option<String> {
    std::fs::read_to_string(arquivo(a)).ok()
}
fn ui(a: &mut App, nome: &str, valor: Value) -> Result<Value, String> {
    a.n.comando(Tela::Principal, nome, Some(&valor).filter(|v| !v.is_null()))
}
fn salvar(a: &mut App, atual: &str, nova: &str, minutos: u32) -> Result<Value, String> {
    ui(a, "password-save", json!({ "current": atual, "password": nova, "confirmation": nova, "minutes": minutos }))
}
fn destravar(a: &mut App, senha: &str) -> Result<Value, String> {
    a.n.comando(Tela::Bloqueio, "password-unlock", Some(&senha.into()))
}
fn espera_a_vez(a: &mut App) {
    a.mundo.relogio.fetch_add(61_000, Ordering::SeqCst);
}
/// App com senha, aberto e destravado, sem efeitos pendentes.
fn com_senha(minutos: u32) -> App {
    let mut a = App::novo(json!({ "setupDone": true }));
    salvar(&mut a, "", SENHA, minutos).unwrap();
    a.colher();
    a.feitos.clear();
    a
}
fn travar(a: &mut App) {
    ui(a, "password-now", Value::Null).unwrap();
    assert!(a.n.bloqueado());
}

#[test]
fn senha_guardada_pelo_app_atual_abre_aqui() {
    let f: Value = serde_json::from_str(include_str!("../../preferencias/tests/fixtures/senha.json")).unwrap();
    let registros = f["registros"].as_array().unwrap();
    assert_eq!(registros.len(), 3);
    for r in registros {
        let mut a = App::novo(json!({ "setupDone": true }));
        std::fs::write(arquivo(&a), r["conteudo"].as_str().unwrap()).unwrap();
        a.reabrir();
        a.mundo.relogio.store(1_796_000_000_000, Ordering::SeqCst); // A hora em que o gerador os gravou.
        espera_a_vez(&mut a); // O terceiro foi gravado logo depois de um erro.
        assert!(a.n.bloqueado());
        assert!(destravar(&mut a, "ficticia-errada").unwrap_err().starts_with("Senha incorreta."));
        espera_a_vez(&mut a);
        assert_eq!(destravar(&mut a, r["senha"].as_str().unwrap()), Ok(Value::Null));
        assert_eq!(a.n.estado()["passwordLock"], json!({ "enabled": true, "minutes": r["minutos"] }));
        // Destravou e zerou a contagem, sem trocar sal nem hash.
        let (antes, depois): (Value, Value) = (serde_json::from_str(r["conteudo"].as_str().unwrap()).unwrap(), serde_json::from_str(&guardado(&a).unwrap()).unwrap());
        assert_eq!((&antes["salt"], &antes["hash"], &depois["failures"]), (&depois["salt"], &depois["hash"], &json!(0)));
    }
}

#[test]
fn guardar_trocar_e_remover_pedem_a_senha_atual() {
    let mut a = App::novo(json!({ "setupDone": true }));
    assert_eq!(a.n.estado()["passwordLock"], json!({ "enabled": false, "minutes": 0 }));
    assert_eq!(ui(&mut a, "password-now", Value::Null), Ok(json!({ "enabled": false, "minutes": 0 })), "sem senha não há o que travar");
    assert!(!a.n.bloqueado() && guardado(&a).is_none());
    assert!(salvar(&mut a, "", "curta", 5).unwrap_err().contains("pelo menos 6"));
    assert!(ui(&mut a, "password-save", json!({ "current": "", "password": SENHA, "confirmation": OUTRA, "minutes": 5 })).unwrap_err().contains("confirme"));
    assert!(guardado(&a).is_none());
    assert_eq!(salvar(&mut a, "", SENHA, 5), Ok(json!({ "enabled": true, "minutes": 5 })));
    let v: Value = serde_json::from_str(&guardado(&a).unwrap()).unwrap();
    assert_eq!((v["params"].clone(), v["salt"].as_str().unwrap().len(), v["hash"].as_str().unwrap().len()), (json!({ "N": 32768, "r": 8, "p": 1 }), 32, 64));
    let primeiro = guardado(&a);

    for (nome, valor) in [("password-remove", json!({ "current": OUTRA })), ("password-remove", json!({ "current": "" })), ("password-save", json!({ "current": OUTRA, "password": OUTRA, "confirmation": OUTRA, "minutes": 0 }))] {
        assert!(ui(&mut a, nome, valor).unwrap_err().starts_with("Senha incorreta."), "{nome}");
        let depois: Value = serde_json::from_str(&guardado(&a).unwrap()).unwrap();
        assert_eq!((&depois["hash"], &depois["salt"]), (&v["hash"], &v["salt"]));
        assert_eq!(ui(&mut a, "password-remove", json!({ "current": SENHA })), Err("Aguarde antes de tentar novamente.".into()), "nem a certa vale antes da hora");
        espera_a_vez(&mut a);
    }
    // Só o tempo muda com a nova em branco; trocar a senha troca também o sal.
    assert_eq!(salvar(&mut a, SENHA, "", 30), Ok(json!({ "enabled": true, "minutes": 30 })));
    salvar(&mut a, SENHA, SENHA, 30).unwrap();
    let novo: Value = serde_json::from_str(&guardado(&a).unwrap()).unwrap();
    assert!(novo["salt"] != v["salt"] && novo["hash"] != v["hash"] && guardado(&a) != primeiro);

    assert_eq!(ui(&mut a, "password-remove", json!({ "current": SENHA })), Ok(json!({ "enabled": false, "minutes": 0 })));
    assert!(guardado(&a).is_none());
    a.reabrir();
    assert!(!a.n.bloqueado());
    let nomes: Vec<String> = std::fs::read_dir(&a.pasta).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).filter(|n| n.contains("password")).collect();
    assert!(nomes.is_empty(), "{nomes:?}");
}

/// Um arquivo estragado trava o app, nenhuma senha o abre, e nada o apaga nem o conserta.
#[test]
fn arquivo_corrompido_nao_abre_sem_senha_nem_perde_a_senha() {
    let bom = guardado(&com_senha(5)).unwrap();
    let mudado = |f: &dyn Fn(&mut Value)| {
        let mut v: Value = serde_json::from_str(&bom).unwrap();
        f(&mut v);
        v.to_string()
    };
    let ruins = [
        String::new(), "{".into(), "null".into(), "{}".into(), "[]".into(), bom[..bom.len() - 9].into(),
        mudado(&|v| v["hash"] = "".into()), mudado(&|v| drop(v.as_object_mut().unwrap().remove("hash"))), mudado(&|v| v["params"]["N"] = 2.into()),
        mudado(&|v| v["failures"] = (-1).into()), mudado(&|v| v["extra"] = true.into()),
    ];
    for ruim in ruins {
        let mut a = App::novo(json!({ "setupDone": true }));
        std::fs::write(arquivo(&a), &ruim).unwrap();
        a.reabrir();
        assert!(a.n.bloqueado(), "{ruim}");
        for senha in [SENHA, "", "undefined"] {
            assert_eq!(destravar(&mut a, senha), Err("Registro de bloqueio indisponível.".into()), "{ruim}");
        }
        assert_eq!(ui(&mut a, "password-remove", json!({ "current": SENHA })), Err(TRAVADO.into()));
        assert_eq!(salvar(&mut a, "", OUTRA, 0), Err(TRAVADO.into()));
        a.passar(3_000);
        assert!(a.n.bloqueado() && a.n.recriar_preferencias(a.n.trava().geracao()).is_err());
        assert_eq!(guardado(&a).as_deref(), Some(ruim.as_str()), "o arquivo fica como estava");
    }
    // Bytes que não são texto, e algo que não é arquivo.
    let mut a = App::novo(json!({}));
    std::fs::write(arquivo(&a), [0xff, 0xfe, 0x00]).unwrap();
    a.reabrir();
    assert!(a.n.bloqueado() && destravar(&mut a, SENHA).is_err());
    let mut a = App::novo(json!({}));
    std::fs::create_dir(arquivo(&a)).unwrap();
    a.reabrir();
    assert!(a.n.bloqueado() && destravar(&mut a, SENHA).is_err() && arquivo(&a).is_dir());
}

/// Cada erro espera mais, até 60 s, e a contagem sobrevive a fechar e abrir o app.
#[test]
fn senha_errada_espera_cada_vez_mais() {
    let mut a = com_senha(0);
    travar(&mut a);
    for s in [1u64, 2, 4, 8, 16, 32, 60, 60] {
        assert_eq!(destravar(&mut a, OUTRA), Err(format!("Senha incorreta. Aguarde {s} s.")));
        a.reabrir();
        a.mundo.relogio.fetch_add(s * 1_000 - 1, Ordering::SeqCst);
        assert_eq!(destravar(&mut a, SENHA), Err("Aguarde antes de tentar novamente.".into()));
        a.mundo.relogio.fetch_add(1, Ordering::SeqCst);
    }
    assert!(a.n.bloqueado());
    destravar(&mut a, SENHA).unwrap();
    assert!(!a.n.bloqueado());
    assert_eq!(destravar(&mut a, SENHA), Err("Comando inválido".into()), "destravado, a tela da senha não é atendida");
}

/// Travado, nenhuma tela consegue nada além de tentar a senha, com nenhum pedido e nenhum valor.
#[test]
fn travado_nenhum_pedido_passa() {
    let mut a = com_senha(5);
    travar(&mut a);
    a.colher();
    a.feitos.clear();
    let antes = (guardado(&a), std::fs::read_to_string(a.pasta.join("preferences.json")).unwrap());
    let valores = [None, Some(json!(true)), Some(json!(0)), Some(json!("settings")), Some(json!({ "id": 0 })), Some(json!({ "id": 0, "enabled": false })), Some(json!({ "current": SENHA })),
        Some(json!({ "current": SENHA, "password": OUTRA, "confirmation": OUTRA, "minutes": 0 }))];
    let nomes: Vec<&str> = FUNCIONAM.iter().copied().chain(FALTAM.iter().flat_map(|(_, l)| l.iter().copied())).chain(["", "inventado", "STATE", "password-unlock "]).collect();
    for tela in Tela::todas() {
        for nome in &nomes {
            for valor in &valores {
                let r = a.n.comando(tela, nome, valor.as_ref());
                match (tela, *nome, valor) {
                    (Tela::Bloqueio, "state", None) => assert_eq!(r, Ok(json!({ "locked": true }))),
                    // Um texto qualquer é uma tentativa: conferida mais abaixo.
                    (Tela::Bloqueio, "password-unlock", Some(Value::String(_))) => assert!(r.is_err()),
                    _ => assert_eq!(r, Err(TRAVADO.into()), "{tela:?} {nome} {valor:?}"),
                }
            }
        }
        // A senha certa, vinda de outra tela, também não abre.
        if tela != Tela::Bloqueio {
            assert_eq!(a.n.comando(tela, "password-unlock", Some(&SENHA.into())), Err(TRAVADO.into()));
        }
    }
    for ruim in [json!(null), json!(["x"]), json!({ "0": SENHA }), json!("x".repeat(257))] {
        assert_eq!(a.n.comando(Tela::Bloqueio, "password-unlock", Some(&ruim)), Err(TRAVADO.into()));
    }
    assert!(a.n.bloqueado());
    a.colher();
    assert!(a.feitos.is_empty(), "{:?}", a.feitos);
    let depois: Value = serde_json::from_str(&guardado(&a).unwrap()).unwrap();
    let era: Value = serde_json::from_str(&antes.0.unwrap()).unwrap();
    assert_eq!((&depois["salt"], &depois["hash"], &depois["minutes"]), (&era["salt"], &era["hash"], &era["minutes"]));
    assert_eq!(std::fs::read_to_string(a.pasta.join("preferences.json")).unwrap(), antes.1);
}

#[test]
fn travado_so_a_tela_da_senha_aparece_e_nada_conta_das_contas() {
    let mut a = com_senha(5);
    ui(&mut a, "identity", json!({ "id": 0, "name": "NomeVisivel", "color": "#ffffff" })).unwrap();
    ui(&mut a, "mute", json!({ "id": 2 })).unwrap();
    ui(&mut a, "report-toggle", Value::Null).unwrap();
    a.n.site_bloqueado(0, "site.invalid");
    a.colher();
    a.feitos.clear();
    travar(&mut a);
    a.colher();
    let e = std::mem::take(&mut a.feitos);
    for esperado in [Efeito::Organizar, Efeito::Publicar, Efeito::FecharRelatorio, Efeito::LimparSenhas, Efeito::FecharDialogos, Efeito::RecolherNotificacoes, Efeito::FocarTela(Tela::Bloqueio)] {
        assert!(e.contains(&esperado), "{esperado:?} em {e:?}");
    }
    let mudos = |e: &[Efeito]| e.iter().filter_map(|x| if let Efeito::Som { conta, mudo } = x { Some((*conta, *mudo)) } else { None }).collect::<Vec<_>>();
    assert_eq!(mudos(&e), [(0, true), (1, true), (2, true), (3, true)]);
    for (largura, altura) in [(1360.0, 900.0), (640.0, 480.0)] {
        a.n.janela_medida(largura, altura);
        let d = a.n.desenho();
        assert!(d.contas.iter().all(Option::is_none));
        for (t, area) in &d.telas {
            assert_eq!(area.map(|a| (a.x, a.y, a.largura, a.altura)), (*t == Tela::Bloqueio).then_some((0.0, 0.0, largura, altura)), "{t:?}");
        }
    }
    assert_eq!(Tela::DA_JANELA.last(), Some(&Tela::Bloqueio), "a última fica por cima");
    for t in Tela::todas() {
        assert_eq!(a.n.publicacao(t), if t == Tela::Principal { json!({ "locked": true }) } else { Value::Null }, "{t:?}");
    }
    assert_eq!((a.n.titulo("App"), a.n.tomar_mensagem()), ("App".into(), None));
    // Uma página que pega o teclado o devolve, e clicar numa notificação antiga não abre a conta.
    a.colher();
    a.feitos.clear();
    a.n.conta_em_foco(1);
    a.n.notificacao_clicada(Some(1));
    a.colher();
    assert_eq!(std::mem::take(&mut a.feitos), [Efeito::FocarTela(Tela::Bloqueio), Efeito::MostrarJanela, Efeito::FocarTela(Tela::Bloqueio)]);
    // Uma conta que termina de abrir travada nasce sem som.
    a.n.conta_pronta(1);
    a.colher();
    assert_eq!(mudos(&a.feitos), [(1, true)]);
    a.feitos.clear();

    destravar(&mut a, SENHA).unwrap();
    a.colher();
    assert_eq!(mudos(&a.feitos), [(0, false), (1, false), (2, true), (3, false)], "volta o som de cada uma");
    assert!(a.feitos.contains(&Efeito::Organizar) && a.feitos.contains(&Efeito::Publicar) && a.feitos.contains(&Efeito::FocarTela(Tela::Principal)));
    assert!(a.n.desenho().contas.iter().all(Option::is_some));
    assert_eq!(a.n.estado()["accounts"][0]["name"], "NomeVisivel");
    assert!(a.n.titulo("App").contains("site.invalid") && a.n.tomar_mensagem().is_some(), "o que esperava aparece");
}

/// Nada com nome de conta ou texto do jogo sai enquanto está travado, nem no Windows nem no celular.
#[test]
fn travado_os_avisos_saem_sem_detalhe_e_o_celular_espera() {
    let mut a = com_senha(0);
    ui(&mut a, "identity", json!({ "id": 0, "name": "NomeVisivel", "color": "#ffffff" })).unwrap();
    ui(&mut a, "remote-options", json!({ "channel": "ntfy", "secret": "https://ntfy.invalid/topico" })).unwrap();
    // Um teste a caminho quando o app trava: é abandonado, e a tela que esperava não recebe o estado.
    ui(&mut a, "remote-test", Value::Null).unwrap();
    let espera = a.n.tomar_espera().unwrap();
    let ficha = a.envios()[0].ficha;
    ui(&mut a, "period-test", Value::Null).unwrap();
    a.envios(); // Pedido antes de travar.
    travar(&mut a);
    assert!(a.cancelados().contains(&ficha));
    a.n.envio_respondido(ficha, RespostaLeitura::Http { status: 200, corpo: Vec::new() });
    a.n.envio_respondido(ficha, RespostaLeitura::Abortado);
    let respostas = a.respostas();
    assert!(respostas.contains(&(espera, Err(TRAVADO.into()))) && respostas.iter().all(|(_, r)| r.is_err()), "{respostas:?}");

    for i in 0..4 {
        a.n.pagina_caiu(i);
    }
    a.passar(60_000);
    let avisos = a.notificacoes();
    let sem_detalhe = Notificacao { titulo: "PokeIdle Multi".into(), texto: "Há uma atualização de atividade no aplicativo.".into(), conta: None, espera: None, geracao: None, acao: None };
    assert!(!avisos.is_empty() && avisos.iter().all(|n| *n == sem_detalhe), "{avisos:?}");
    assert!(a.envios().is_empty());

    destravar(&mut a, SENHA).unwrap();
    ui(&mut a, "remote-test", Value::Null).unwrap();
    assert_eq!(a.envios().len(), 1, "destravado, o celular volta");
}

/// A janela de salvar aberta na hora de travar não grava nada, nem se a resposta chegar depois de destravar e de a pessoa
/// começar outra exportação: a resposta velha não vale, e a nova continua valendo.
#[test]
fn exportacao_em_andamento_morre_ao_travar() {
    let mut a = com_senha(5);
    let pedir = |a: &mut App| {
        a.n.comando(Tela::Principal, "history-export", None).unwrap();
        a.tirar(|e| if let Efeito::EscolherArquivo { operacao, .. } = e { Some(*operacao) } else { None })[0]
    };
    let velha = pedir(&mut a);
    travar(&mut a);
    let (vazou, certo) = (a.pasta.join("vazou.csv"), a.pasta.join("certo.csv"));
    let escolha = |p: &PathBuf| Ok(Escolha { cancelado: false, caminho: Some(p.to_string_lossy().into()) });
    assert_eq!(a.n.exportar(velha, escolha(&vazou)), Err(TRAVADO.into()));
    destravar(&mut a, SENHA).unwrap();
    assert!(a.n.exportar(velha, escolha(&vazou)).is_err());
    let nova = pedir(&mut a);
    assert_eq!(a.n.exportar(velha, escolha(&vazou)), Err(TRAVADO.into()));
    assert!(!vazou.exists());
    assert_eq!(a.n.exportar(nova, escolha(&certo)), Ok(json!(true)));
    assert!(certo.exists());
}

#[test]
fn trava_sozinho_depois_do_tempo_sem_ninguem_mexer() {
    let mut a = com_senha(5);
    a.mundo.ocioso.store(299, Ordering::SeqCst);
    a.passar(2_000);
    assert!(!a.n.bloqueado());
    a.mundo.ocioso.store(300, Ordering::SeqCst);
    a.passar(1_000);
    assert!(a.n.bloqueado() && a.feitos.contains(&Efeito::FocarTela(Tela::Bloqueio)));
    a.mundo.ocioso.store(0, Ordering::SeqCst);
    a.passar(1_000);
    assert!(a.n.bloqueado(), "mexer no mouse não destrava");
    a.reabrir();
    assert!(a.n.bloqueado(), "com senha, o app sempre abre travado");
    let mut a = com_senha(0);
    a.mundo.ocioso.store(1_000_000, Ordering::SeqCst);
    a.passar(2_000);
    assert!(!a.n.bloqueado(), "tempo desligado");
    // O Windows deixa de responder: vale o último toque conhecido, em vez de a pessoa parecer sempre presente.
    let mut a = com_senha(5);
    a.passar(1_000);
    a.mundo.ocioso.store(u64::MAX, Ordering::SeqCst);
    a.passar(299_000);
    assert!(!a.n.bloqueado());
    a.passar(1_000);
    assert!(a.n.bloqueado());
    destravar(&mut a, SENHA).unwrap();
    a.passar(299_000);
    assert!(!a.n.bloqueado(), "digitar a senha também é mexer no computador");
}

/// Sem conseguir gravar, nada muda: nem a senha de antes, nem a falta dela, e não sobra temporário com hash.
#[test]
fn disco_com_problema_nao_muda_a_protecao() {
    let mut a = App::novo(json!({ "setupDone": true }));
    std::fs::create_dir(arquivo(&a)).unwrap(); // Uma pasta no lugar: a troca do arquivo falha.
    std::fs::write(arquivo(&a).join("x"), "").unwrap();
    let erro = salvar(&mut a, "", SENHA, 5).unwrap_err();
    assert!(erro.starts_with("Não foi possível gravar o bloqueio por senha ("), "{erro}");
    assert_eq!(a.n.estado()["passwordLock"]["enabled"], false);
    let sobras = std::fs::read_dir(&a.pasta).unwrap().filter(|e| e.as_ref().unwrap().file_name().to_string_lossy().starts_with("password-lock.json.")).count();
    assert_eq!(sobras, 0);

    let mut a = com_senha(5);
    travar(&mut a);
    std::fs::remove_file(arquivo(&a)).unwrap();
    std::fs::create_dir(arquivo(&a)).unwrap();
    std::fs::write(arquivo(&a).join("x"), "").unwrap();
    assert!(destravar(&mut a, OUTRA).unwrap_err().starts_with("Não foi possível gravar"));
    assert!(a.n.bloqueado(), "um erro de disco não abre");
}

/// Senha, sal e hash não aparecem em registro, erro, estado, efeito nem noutro arquivo.
#[test]
fn senha_e_hash_nao_vazam() {
    let mut a = com_senha(5);
    let mut ditos = vec![format!("{:?}", salvar(&mut a, OUTRA, OUTRA, 0))];
    espera_a_vez(&mut a);
    ditos.push(format!("{:?}", salvar(&mut a, SENHA, "SECRETA-sem-par", 7)));
    ditos.push(format!("{:?}", ui(&mut a, "password-save", json!({ "current": SENHA, "password": OUTRA, "confirmation": "SECRETA", "minutes": 5 }))));
    travar(&mut a);
    ditos.push(format!("{:?}", destravar(&mut a, OUTRA)));
    ditos.push(format!("{:?}", a.n.comando(Tela::Principal, "password-unlock", Some(&SENHA.into()))));
    espera_a_vez(&mut a);
    ditos.push(format!("{:?}", destravar(&mut a, SENHA)));
    ditos.push(format!("{:?}", salvar(&mut a, SENHA, OUTRA, 15)));
    let v: Value = serde_json::from_str(&guardado(&a).unwrap()).unwrap();
    ditos.extend(Tela::todas().map(|t| a.n.publicacao(t).to_string()));
    a.colher();
    ditos.push(format!("{:?}", a.feitos));
    ditos.push(ui(&mut a, "log-read", Value::Null).unwrap().to_string());
    a.n.encerrar();
    let mut pastas = vec![a.pasta.clone()];
    while let Some(p) = pastas.pop() {
        for e in std::fs::read_dir(p).unwrap().map(|e| e.unwrap().path()) {
            if e.is_dir() {
                pastas.push(e);
            } else if e != arquivo(&a) {
                ditos.push(String::from_utf8_lossy(&std::fs::read(e).unwrap()).into());
            }
        }
    }
    let tudo = ditos.join("\n");
    for segredo in ["SECRETA", v["salt"].as_str().unwrap(), v["hash"].as_str().unwrap()] {
        assert!(!tudo.contains(segredo), "vazou {segredo}");
    }
    // O próprio arquivo não tem a senha, e o registro conta o que houve.
    assert!(!guardado(&a).unwrap().contains("SECRETA"));
    for evento in ["tentativa falhou", "desbloqueado", "Proteção configurada"] {
        assert!(tudo.contains(evento), "{evento}");
    }
}
