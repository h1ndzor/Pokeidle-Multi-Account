mod comum;
use comum::*;
use dados::history::{blank_rows, Historico, MAX_VALUE};
use dados::js::Js;
use dados::period_summary::*;
use dados::tempo::{Dia, Fuso};
use std::collections::HashMap;

/// Fuso reconstruído das viradas gravadas pelo gerador.
struct Tabela(Vec<(i64, i64)>);

impl Fuso for Tabela {
    fn deslocamento_ms(&self, utc: i64) -> i64 {
        let i = self.0.partition_point(|&(de, _)| de <= utc);
        self.0[i.saturating_sub(1)].1
    }
}

fn tabela(f: &Js, zona: &str) -> Tabela {
    Tabela(lista(campo(f, "fusos"), zona).iter().map(|v| (num(&itens(v)[0]) as i64, num(&itens(v)[1]) as i64)).collect())
}

/// Disco em memória com falha num dos quatro passos.
#[derive(Default)]
struct Memoria {
    arquivos: HashMap<String, String>,
    falha: Option<(String, String)>,
}

impl Memoria {
    fn com(texto: Option<&str>) -> Memoria {
        let mut m = Memoria::default();
        if let Some(t) = texto {
            m.arquivos.insert("stats".into(), t.into());
        }
        m
    }
    fn falhar(&mut self, falha: &Js) {
        self.falha = falha.get("etapa").map(|e| (texto(e).into(), texto(campo(falha, "code")).into()));
    }
    fn erro(code: &str, etapa: &str) -> ErroDisco {
        ErroDisco { nao_existe: code == "ENOENT", mensagem: format!("disco:{etapa}:{code}") }
    }
    fn passo(&self, etapa: &str) -> Result<(), ErroDisco> {
        match &self.falha {
            Some((e, code)) if e == etapa => Err(Memoria::erro(code, etapa)),
            _ => Ok(()),
        }
    }
    fn achar(&self, nome: &str) -> Result<String, ErroDisco> {
        self.arquivos.get(nome).cloned().ok_or_else(|| Memoria::erro("ENOENT", "ausente"))
    }
    fn conteudo(&self, nome: &str) -> Js {
        self.arquivos.get(nome).cloned().into()
    }
}

impl Disco for Memoria {
    fn tamanho(&mut self, c: &str) -> Result<u64, ErroDisco> {
        self.passo("stat")?;
        self.achar(c).map(|t| t.len() as u64)
    }
    fn ler(&mut self, c: &str) -> Result<Vec<u8>, ErroDisco> {
        self.passo("read")?;
        self.achar(c).map(String::into_bytes)
    }
    fn gravar_restrito(&mut self, c: &str, texto: &str) -> Result<(), ErroDisco> {
        self.passo("write")?;
        self.arquivos.insert(c.into(), texto.into());
        Ok(())
    }
    fn renomear(&mut self, de: &str, para: &str) -> Result<(), ErroDisco> {
        self.passo("rename")?;
        let t = self.achar(de)?;
        self.arquivos.remove(de);
        self.arquivos.insert(para.into(), t);
        Ok(())
    }
}

fn tipo(v: &Js) -> Tipo {
    if texto(v) == "weekly" {
        Tipo::Semanal
    } else {
        Tipo::Diario
    }
}

fn textos(v: &[String]) -> Js {
    Js::Arr(v.iter().map(|s| s.as_str().into()).collect())
}

fn chaves(v: &Js) -> Vec<String> {
    itens(v).iter().map(|s| texto(s).to_string()).collect()
}

/// Executa um passo do roteiro; devolve a saída a comparar com a do original.
fn executar(store: &mut Store, disco: &mut Memoria, fuso: &Tabela, passo: &Js, onde: &str) -> Result<Option<Js>, Erro> {
    let t = num(campo(passo, "t")) as i64;
    let id = || num(campo(passo, "id")) as i64;
    Ok(match texto(campo(passo, "op")) {
        "sample" => {
            let resultado = Some(campo(passo, "resultado")).filter(|r| **r != Js::Null);
            let fonte = num(campo(passo, "fonte")) as u64;
            store.sample(id(), resultado, campo(passo, "ativo").truthy(), t, fonte, fuso)?;
            None
        }
        "record" => {
            store.record(id(), num(campo(passo, "tipo")) as i64, t, fuso)?;
            None
        }
        "flush" => {
            store.flush(disco)?;
            None
        }
        "due" => {
            let (tipo, hora) = (tipo(campo(passo, "tipo")), num(campo(passo, "hora")));
            igual(&textos(&period(fuso.agora(t), tipo == Tipo::Semanal, hora)), campo(passo, "periodo"), onde);
            Some(store.due(tipo, fuso.agora(t), hora).map(|k| textos(&k)).into())
        }
        "claim" => Some(store.claim(tipo(campo(passo, "tipo")), &chaves(campo(passo, "chaves")), disco)?.into()),
        "message" => {
            let k = chaves(campo(passo, "chaves"));
            Some(store.message(&k, campo(passo, "privado").truthy(), campo(passo, "contas").as_num())?.into())
        }
        "snapshot" => Some(store.snapshot()?.para_js()),
        _ => {
            if let Some(novo) = passo.get("trocar") {
                match novo.as_str() {
                    Some(t) => disco.arquivos.insert("stats".into(), t.into()),
                    None => disco.arquivos.remove("stats"),
                };
            }
            *store = Store::open("stats", disco);
            None
        }
    })
}

#[test]
fn meia_noite_e_hora_local_iguais_nas_viradas() {
    let f = fixture(include_str!("fixtures/period_summary.json"));
    let casos = lista(&f, "meiasNoites");
    assert!(casos.len() >= 300);
    for c in casos {
        let c = itens(c);
        let fuso = tabela(&f, texto(&c[0]));
        let data: Vec<f64> = itens(&c[1]).iter().map(num).collect();
        let dia = Dia::de(data[0] as i64, data[1] as u32, data[2] as i64);
        let meia = num(&c[2]) as i64;
        assert_eq!(fuso.meia_noite(dia), meia, "{}", c[0].stringify() + &c[1].stringify());
        let antes = fuso.agora(meia - 1);
        assert_eq!(antes.dia.chave(), texto(&c[3]));
        assert_eq!(f64::from(antes.hora), num(&c[4]));
    }
}

#[test]
fn roteiros_com_falha_de_disco_e_viradas_de_fuso() {
    let f = fixture(include_str!("fixtures/period_summary.json"));
    let mut erros = HashMap::new();
    for (n, roteiro) in lista(&f, "roteiros").iter().enumerate() {
        let fuso = tabela(&f, texto(campo(roteiro, "zona")));
        let inicial = campo(roteiro, "inicial").as_str();
        let mut disco = Memoria::com(inicial);
        let mut store = Store::open("stats", &mut disco);
        let mut arquivo = campo(roteiro, "inicial").clone();
        for (i, passo) in lista(roteiro, "passos").iter().enumerate() {
            let onde = format!("roteiro {n} ({}) passo {i}: {}", texto(campo(roteiro, "zona")), texto(campo(passo, "op")));
            disco.falhar(campo(passo, "falha"));
            match executar(&mut store, &mut disco, &fuso, passo, &onde) {
                Ok(saida) => {
                    assert_eq!(passo.get("erro"), None, "{onde}");
                    if let Some(saida) = saida {
                        igual(&saida, campo(passo, "saida"), &onde);
                    }
                }
                Err(e) => {
                    igual(&e.to_string().into(), campo(passo, "erro"), &onde);
                    *erros.entry(e.to_string()).or_insert(0) += 1;
                }
            }
            if let Some(novo) = passo.get("arquivo") {
                arquivo = novo.clone();
            }
            igual(&disco.conteudo("stats"), &arquivo, &onde);
            igual(&disco.conteudo("stats.tmp"), campo(passo, "tmp"), &onde);
        }
    }
    assert!(erros.len() >= 5, "{erros:?}");
}

#[test]
fn retencao_de_noventa_dias() {
    let f = fixture(include_str!("fixtures/period_summary.json"));
    let r = campo(&f, "retencao");
    let fuso = tabela(&f, "UTC");
    let mut disco = Memoria::default();
    let mut store = Store::open("stats", &mut disco);
    let mut recusados = 0;
    for passo in lista(r, "passos") {
        let saida = store.record(0, 2, num(campo(passo, "t")) as i64, &fuso);
        let erro: Js = saida.err().map(|e| e.to_string()).into();
        recusados += i32::from(erro != Js::Null);
        igual(&erro, &passo.get("erro").cloned().unwrap_or_default(), "retenção");
    }
    store.flush(&mut disco).unwrap();
    igual(&disco.conteudo("stats"), campo(r, "final"), "arquivo final");
    assert!(recusados >= 2);
}

struct Contexto<'a> {
    passo: &'a Js,
    fuso: &'a Tabela,
    consultas: usize,
}

impl ContextoResumo for Contexto<'_> {
    fn pausado(&mut self) -> bool {
        let pausas = lista(self.passo, "pausas");
        let v = pausas[self.consultas.min(pausas.len() - 1)].truthy();
        self.consultas += 1;
        v
    }
    fn configuracao(&mut self) -> ConfigResumo {
        ConfigResumo {
            agora: self.fuso.agora(num(campo(self.passo, "t")) as i64),
            resumo: campo(self.passo, "resumo").clone(),
            privado: campo(self.passo, "privado").truthy(),
            contas: campo(self.passo, "contas").as_num(),
            silencio: campo(self.passo, "quieto").truthy(),
        }
    }
}

#[derive(Debug)]
struct Falha(String);
impl From<Erro> for Falha {
    fn from(e: Erro) -> Falha {
        Falha(e.to_string())
    }
}

#[test]
fn despacho_uma_vez_por_periodo() {
    let f = fixture(include_str!("fixtures/period_summary.json"));
    let fuso = tabela(&f, "UTC");
    let mut total = 0;
    for (n, d) in lista(&f, "despachos").iter().enumerate() {
        let mut disco = Memoria::com(Some(texto(campo(d, "inicial"))));
        let mut store = Store::open("stats", &mut disco);
        let mut despachante = Despachante::default();
        for (i, passo) in lista(d, "passos").iter().enumerate() {
            let onde = format!("despacho {n} passo {i}");
            disco.falhar(campo(passo, "falha"));
            let teste = campo(passo, "teste").truthy();
            let falha_no_envio = campo(passo, "envio").as_num().map(|v| v as usize);
            let mut enviados: Vec<String> = Vec::new();
            let mut contexto = Contexto { passo, fuso: &fuso, consultas: 0 };
            let mut chamar = |enviados: &mut Vec<String>| {
                despachante
                    .executar(teste, &mut store, &mut disco, &mut contexto, |m| {
                        enviados.push(m);
                        if falha_no_envio == Some(enviados.len()) {
                            Err(Falha("envio".into()))
                        } else {
                            Ok(())
                        }
                    })
                    .err()
                    .map(|e| e.0)
            };
            let mut erro = chamar(&mut enviados);
            // `Promise.all([run(), run()])`: a segunda só roda se a primeira terminou sem esperar
            // envio; vale o primeiro erro.
            if campo(passo, "dupla").truthy() && enviados.is_empty() {
                let segundo = chamar(&mut enviados);
                erro = erro.or(segundo);
            }
            total += enviados.len();
            igual(&erro.into(), &passo.get("erro").cloned().unwrap_or_default(), &onde);
            igual(&textos(&enviados), campo(passo, "enviados"), &onde);
            igual(&disco.conteudo("stats"), campo(passo, "arquivo"), &onde);
        }
    }
    assert!(total >= 40, "{total}");
}

#[test]
fn uma_rodada_por_vez() {
    let mut d = Despachante::default();
    assert!(d.iniciar(false, true).is_none());
    let rodada = d.iniciar(false, false).unwrap();
    assert!(d.iniciar(false, false).is_none());
    d.encerrar(rodada);
    assert!(d.iniciar(true, false).is_some());
}

#[test]
fn preferencia_e_arquivos_das_versoes_antigas() {
    let f = fixture(include_str!("fixtures/period_summary.json"));
    assert_eq!(defaults().stringify(), campo(&f, "padrao").stringify());
    for c in lista(&f, "prefs") {
        let c = itens(c);
        assert_eq!(valid_pref(&c[0]), c[1].truthy(), "{}", c[0].stringify());
    }
    let fuso = tabela(&f, "UTC");
    let arquivos = [include_str!("fixtures/period-stats-legado.json"), include_str!("fixtures/period-stats-1.3.json")];
    for (arquivo, esperado) in arquivos.iter().zip(lista(&f, "antigos")) {
        let mut disco = Memoria::com(Some(arquivo));
        let mut store = Store::open("stats", &mut disco);
        igual(&store.snapshot().unwrap().para_js(), campo(esperado, "snapshot"), "snapshot");
        let k = chaves(campo(esperado, "chaves"));
        assert_eq!(store.message(&k, false, Some(4.0)).unwrap(), texto(campo(esperado, "mensagem")));
        store.flush(&mut disco).unwrap();
        // O legado é regravado como versão 2; o da 1.3 continua byte a byte.
        igual(&disco.conteudo("stats"), campo(esperado, "aberto"), "aberto");
        store.record(3, 2, 1_796_990_400_000, &fuso).unwrap(); // 11/12/2026 12:00 UTC
        let reservou = store.claim(Tipo::Diario, &["2026-12-10".to_string()], &mut disco).unwrap();
        igual(&reservou.into(), campo(esperado, "reservou"), "reserva");
        igual(&disco.conteudo("stats"), campo(esperado, "depois"), "depois");
    }
}

const DIA_10: i64 = 1_796_860_800_000; // 2026-12-10 00:00 UTC

/// Histórico válido com o tempo ligado da conta 0 no teto nos dias pedidos.
fn no_teto(dias: &[&str]) -> String {
    let mut h = Historico::default();
    for dia in dias {
        let mut linhas = blank_rows();
        linhas[0][4] = Some(MAX_VALUE);
        h.dias.push((dia.to_string(), linhas));
    }
    h.para_js().stringify()
}

/// Duas leituras ativas, descarga e reabertura.
fn amostrar_e_reabrir(disco: &mut Memoria, antes: i64, depois: i64) -> Historico {
    let utc = Tabela(vec![(0, 0)]);
    let jogando = Js::obj([("inGame", true.into()), ("nick", "x".into())]);
    let mut store = Store::open("stats", disco);
    assert!(store.snapshot().is_ok());
    for t in [antes, depois] {
        store.sample(0, Some(&jogando), true, t, 1, &utc).unwrap();
    }
    store.flush(disco).unwrap();
    Store::open("stats", disco).snapshot().expect("o arquivo continua legível")
}

#[test]
fn tempo_no_teto_reabre() {
    let mut disco = Memoria::com(Some(&no_teto(&["2026-12-10"])));
    let meio_dia = DIA_10 + 43_200_000;
    let h = amostrar_e_reabrir(&mut disco, meio_dia, meio_dia + 1);
    assert_eq!(h.dia("2026-12-10").unwrap()[0][4], Some(MAX_VALUE));
}

#[test]
fn tempo_no_teto_atravessando_a_meia_noite_reabre() {
    let mut disco = Memoria::com(Some(&no_teto(&["2026-12-09", "2026-12-10"])));
    let h = amostrar_e_reabrir(&mut disco, DIA_10 - 1_000, DIA_10 + 1_000);
    for dia in ["2026-12-09", "2026-12-10"] {
        assert_eq!(h.dia(dia).unwrap()[0][4], Some(MAX_VALUE), "{dia}");
    }
}

#[test]
fn estado_que_a_leitura_recusaria_nao_substitui_o_arquivo() {
    let original = no_teto(&["2026-12-10"]);
    let mut disco = Memoria::com(Some(&original));
    let mut store = Store::open("stats", &mut disco);
    // Ano 10000: a chave do dia não cabe no formato do histórico.
    store.record(0, 2, 253_402_300_800_000, &Tabela(vec![(0, 0)])).unwrap();
    assert!(matches!(store.flush(&mut disco), Err(Erro::Invalido(_))));
    assert_eq!(disco.arquivos.len(), 1);
    assert_eq!(disco.arquivos["stats"], original);
}
