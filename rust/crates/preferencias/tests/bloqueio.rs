mod comum;
use comum::*;
use preferencias::bloqueio::{Bloqueio, Cofre, Erro, Pedido};
use preferencias::gravacao::ErroDisco;
use registro::js::Js;
use std::collections::BTreeMap;

const ARQ: &str = "/falso/password-lock.json";

#[derive(Default)]
struct Falso {
    arquivos: BTreeMap<String, String>,
    falhas: BTreeMap<String, String>,
    logs: Vec<Js>,
    tempo: f64,
    sorteados: u32,
}

impl Falso {
    fn exige(&self, metodo: &str) -> Result<(), ErroDisco> {
        self.falhas.get(metodo).map_or(Ok(()), |c| Err(ErroDisco::novo(c)))
    }
}

/// Mesma derivação de brinquedo do gerador. A de verdade está em `senha.rs`.
fn derivar(senha: &str, sal: &str) -> [u8; 32] {
    std::array::from_fn(|i| {
        let h = format!("{sal}|{senha}|{i}").bytes().fold(2_166_136_261u32, |h, b| (h ^ u32::from(b)).wrapping_mul(16_777_619));
        (h & 255) as u8
    })
}

impl Cofre for Falso {
    fn ler(&mut self, p: &str) -> Result<Vec<u8>, ErroDisco> {
        self.exige("ler")?;
        self.arquivos.get(p).map(|t| t.clone().into_bytes()).ok_or_else(|| ErroDisco::novo("ENOENT"))
    }
    fn gravar_novo(&mut self, p: &str, dados: &[u8]) -> Result<(), ErroDisco> {
        self.exige("gravar")?;
        assert!(!self.arquivos.contains_key(p), "temporário repetido");
        self.arquivos.insert(p.into(), String::from_utf8(dados.to_vec()).unwrap());
        Ok(())
    }
    fn renomear(&mut self, de: &str, para: &str) -> Result<(), ErroDisco> {
        self.exige("renomear")?;
        let t = self.arquivos.remove(de).ok_or_else(|| ErroDisco::novo("ENOENT"))?;
        self.arquivos.insert(para.into(), t);
        Ok(())
    }
    fn apagar(&mut self, p: &str) -> Result<(), ErroDisco> {
        self.exige("apagar")?;
        self.arquivos.remove(p).map(|_| ()).ok_or_else(|| ErroDisco::novo("ENOENT"))
    }
    fn agora(&mut self) -> f64 {
        self.tempo
    }
    fn uuid(&mut self) -> String {
        self.sorteados += 1;
        format!("uuid-{}", self.sorteados)
    }
    fn sal(&mut self) -> Option<String> {
        self.exige("sal").ok()?;
        self.sorteados += 1;
        Some(format!("{:02x}", self.sorteados as u8).repeat(16))
    }
    fn derivar(&mut self, senha: &str, sal: &str) -> Option<[u8; 32]> {
        self.exige("derivar").ok()?;
        Some(derivar(senha, sal))
    }
    fn registrar(&mut self, m: &str) {
        self.logs.push(m.into());
    }
}

#[test]
fn roteiros_iguais_ao_original() {
    conferir(&fixture(include_str!("fixtures/bloqueio.json")));
}

/// Conferência pesada com um arquivo gerado fora do repositório (`BLOQUEIO_CASOS=<arquivo>`).
#[test]
fn arquivo_extra() {
    if let Ok(caminho) = std::env::var("BLOQUEIO_CASOS") {
        conferir(&fixture(&std::fs::read_to_string(caminho).expect("arquivo")));
    }
}

fn conferir(dados: &Js) {
    let roteiros = lista(dados, "roteiros");
    assert!(roteiros.len() >= 160);
    let mut destravados = 0;
    for (i, roteiro) in roteiros.iter().enumerate() {
        let mut falso = Falso { tempo: 1_796_000_000_000.0, ..Falso::default() };
        if let Some(t) = roteiro.get("inicial").and_then(Js::as_str) {
            falso.arquivos.insert(ARQ.into(), t.into());
        }
        if let Some(c) = campo(roteiro, "falhaInicial").as_str() {
            falso.falhas.insert("ler".into(), c.into());
        }
        let mut trava = Bloqueio::abrir(ARQ, falso);
        for (j, passo) in lista(roteiro, "passos").iter().enumerate() {
            let onde = format!("roteiro {i}, passo {j}: {}", passo.stringify());
            let mut retorno = Js::Null;
            let resultado: Result<(), Erro> = match texto(passo, "op") {
                "abrir" => Ok(()),
                "destravar" => {
                    let r = trava.unlock(passo.get("valor"));
                    destravados += usize::from(r.is_ok());
                    r
                }
                "atualizar" => {
                    let p = campo(passo, "pedido");
                    trava.update(Pedido {
                        action: passo.get("acao"),
                        current: p.get("current"),
                        password: p.get("password"),
                        confirmation: p.get("confirmation"),
                        minutes: p.get("minutes"),
                    })
                }
                "travar" => {
                    retorno = trava.lock().into();
                    Ok(())
                }
                "ocioso" => {
                    retorno = trava.idle(num(passo, "s")).into();
                    Ok(())
                }
                "tempo" => {
                    trava.cofre.tempo += num(passo, "ms");
                    Ok(())
                }
                "falha" => {
                    trava.cofre.falhas.insert(texto(passo, "metodo").into(), "ENOSPC".into());
                    Ok(())
                }
                "sarar" => {
                    trava.cofre.falhas.clear();
                    Ok(())
                }
                outro => panic!("op {outro}"),
            };
            match resultado {
                Ok(()) => {
                    assert!(passo.get("erro").is_none() && passo.get("disco").is_none(), "esperava erro: {onde}");
                    if let Some(ok) = passo.get("ok") {
                        assert_eq!(retorno.stringify(), ok.stringify(), "{onde}");
                    }
                }
                Err(Erro::Recusa(m)) => assert_eq!(Some(m.as_str()), passo.get("erro").and_then(Js::as_str), "{onde}"),
                Err(Erro::Disco(e)) => assert_eq!(e.codigo.as_deref(), passo.get("disco").and_then(Js::as_str), "{onde}"),
            }
            assert_eq!(trava.locked(), booleano(passo, "travado"), "{onde}");
            let (ligado, minutos) = trava.state();
            let estado = Js::obj([("enabled", ligado.into()), ("minutes", Js::Num(minutos))]);
            assert_eq!(estado.stringify(), campo(passo, "estado").stringify(), "{onde}");
            let arquivos = Js::Obj(trava.cofre.arquivos.iter().map(|(k, v)| (k.clone(), Js::Str(v.clone()))).collect());
            assert_eq!(arquivos.stringify(), campo(passo, "arquivos").stringify(), "{onde}");
            assert_eq!(Js::Arr(std::mem::take(&mut trava.cofre.logs)).stringify(), campo(passo, "logs").stringify(), "{onde}");
        }
    }
    assert!(destravados >= 30, "{destravados}");
}

/// Sem sorteio ou sem a conta, nada é gravado, nada abre e a senha de antes continua valendo.
#[test]
fn sem_sorteio_ou_sem_a_conta_nada_muda() {
    let (senha, outra, minutos) = (Js::Str("ficticia-1".into()), Js::Str("ficticia-2".into()), Js::Num(5.0));
    let salvar = Js::Str("save".into());
    let pedido = |nova| Pedido { action: Some(&salvar), current: Some(&senha), password: Some(nova), confirmation: Some(nova), minutes: Some(&minutos) };
    let falhou = |r: Result<(), Erro>| assert!(matches!(&r, Err(Erro::Recusa(m)) if m.contains("Nada mudou") && !m.contains("ficticia")), "{r:?}");
    let mut trava = Bloqueio::abrir(ARQ, Falso::default());
    for metodo in ["sal", "derivar"] {
        trava.cofre.falhas.insert(metodo.into(), "EIO".into());
        falhou(trava.update(pedido(&senha)));
        assert!(trava.cofre.arquivos.is_empty() && !trava.state().0);
        trava.cofre.falhas.clear();
    }
    trava.update(pedido(&senha)).unwrap();
    let guardado = trava.cofre.arquivos.clone();
    trava.cofre.falhas.insert("sal".into(), "EIO".into());
    falhou(trava.update(pedido(&outra)));
    trava.cofre.falhas.insert("derivar".into(), "EIO".into());
    trava.lock();
    falhou(trava.unlock(Some(&senha)));
    assert!(trava.locked() && trava.cofre.arquivos == guardado);
    trava.cofre.falhas.clear();
    trava.unlock(Some(&senha)).unwrap();
}

/// Cofre muito fundo: mesma decisão de um arquivo ilegível — trava (seguro por
/// padrão), sem derrubar o processo na leitura. Rev. 25/12 do diferencial.
#[test]
fn cofre_muito_fundo_trava_sem_derrubar() {
    let mut falso = Falso::default();
    let fundo = format!("{{\"x\":{}0{}}}", "[".repeat(20_000), "]".repeat(20_000));
    falso.arquivos.insert(ARQ.into(), fundo);
    let bloqueio = Bloqueio::abrir(ARQ, falso);
    assert!(bloqueio.locked(), "cofre ilegível trava");
}
