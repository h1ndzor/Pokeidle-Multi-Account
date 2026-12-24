mod comum;

use comum::*;
use updates::js::Js;
use updates::update_marker::{Fs, Marcador};

/// Disco de mentira com falhas injetáveis e registro de chamadas, como no teste JS.
struct Disco {
    conteudo: std::collections::BTreeMap<String, String>,
    falha_escrita: bool,
    falha_leitura: bool,
    falha_remocao: bool,
    chamadas: Vec<Js>,
}

impl Disco {
    fn inicial(mapa: &Js) -> Disco {
        let mut conteudo = std::collections::BTreeMap::new();
        if let Js::Obj(campos) = mapa {
            for (arquivo, valor) in campos {
                conteudo.insert(arquivo.clone(), texto(valor));
            }
        }
        Disco {
            conteudo,
            falha_escrita: false,
            falha_leitura: false,
            falha_remocao: false,
            chamadas: Vec::new(),
        }
    }
}

impl Fs for Disco {
    fn escrever(&mut self, arquivo: &str, dados: &str) -> Result<(), ()> {
        self.chamadas.push(Js::Arr(vec![
            Js::Str("escrever".into()),
            Js::Str(arquivo.into()),
            Js::Str(dados.into()),
        ]));
        if self.falha_escrita {
            return Err(());
        }
        self.conteudo.insert(arquivo.to_string(), dados.to_string());
        Ok(())
    }

    fn ler(&mut self, arquivo: &str) -> Result<String, ()> {
        self.chamadas.push(Js::Arr(vec![Js::Str("ler".into()), Js::Str(arquivo.into())]));
        if self.falha_leitura {
            return Err(());
        }
        self.conteudo.get(arquivo).cloned().ok_or(())
    }

    fn remover(&mut self, arquivo: &str) -> Result<(), ()> {
        self.chamadas.push(Js::Arr(vec![Js::Str("remover".into()), Js::Str(arquivo.into())]));
        if self.falha_remocao {
            return Err(());
        }
        self.conteudo.remove(arquivo);
        Ok(())
    }
}

fn agora_do(cenario: &Js) -> Box<dyn FnMut() -> Js> {
    match campo(cenario, "agora") {
        Js::Str(s) if s == "NaN" => Box::new(|| Js::Num(f64::NAN)),
        Js::Str(_) => Box::new(|| Js::Null),
        Js::Num(n) => Box::new(move || Js::Num(n)),
        _ => Box::new(|| Js::Num(1.0)),
    }
}

fn resultado_js(r: Option<String>) -> Js {
    r.map_or(Js::Null, Js::Str)
}

fn disco_js(conteudo: &std::collections::BTreeMap<String, String>) -> Js {
    let campos: Vec<(String, Js)> = conteudo
        .iter()
        .map(|(a, c)| (a.clone(), Js::Str(c.clone())))
        .collect();
    Js::Obj(campos)
}

#[test]
fn cenarios_iguais_ao_original() {
    let f = fixture(include_str!("fixtures/update-marker.json"));
    let cenarios = lista(&f, "cenarios");
    assert!(cenarios.len() >= 60, "cenários: {}", cenarios.len());
    for cenario in cenarios {
        let nome = texto(&campo(cenario, "nome"));
        let mut disco = Disco::inicial(&campo(cenario, "inicial"));
        disco.falha_escrita = campo(cenario, "falhaEscrita").truthy();
        disco.falha_leitura = campo(cenario, "falhaLeitura").truthy();
        disco.falha_remocao = campo(cenario, "falhaRemocao").truthy();
        let agora = agora_do(cenario);
        let mut marker = Marcador::novo("marca.json", disco, agora);
        let mut saida: Vec<Js> = Vec::new();
        for passo in lista(cenario, "ops") {
            if passo.get("op") == Some(&Js::Str("marcar".into())) {
                saida.push(Js::Bool(marker.marcar(&campo(passo, "versao"))));
            } else {
                saida.push(resultado_js(marker.consumir()));
            }
        }
        igual(&Js::Arr(saida), &campo(cenario, "resultados"), &nome);
        igual(&disco_js(&marker.fs().conteudo), &campo(cenario, "disco"), &format!("{nome}: disco"));
        igual(&Js::Arr(marker.fs().chamadas.clone()), &campo(cenario, "chamadas"), &format!("{nome}: chamadas"));
    }
}
