mod comum;
use comum::*;
use dados::history_command::*;
use dados::js::Js;
use dados::tempo::Dia;

struct Tela<'a> {
    atual: &'a Js,
    historicos: &'a [Js],
    permitido: bool,
    hoje: Dia,
    chamadas: Vec<&'static str>,
    escritos: Vec<Js>,
}

impl Ambiente for Tela<'_> {
    fn garantir_ativo(&mut self) -> Result<(), String> {
        self.chamadas.push("ativo");
        if campo(self.atual, "bloqueado").truthy() {
            return Err("Bloqueado".into());
        }
        Ok(())
    }
    fn permitido(&mut self, _: &str, _: Option<&Js>) -> bool {
        self.permitido
    }
    fn opcoes(&mut self) -> OpcoesTela {
        self.chamadas.push("opcoes");
        OpcoesTela { privado: campo(self.atual, "privado").truthy(), contas: campo(self.atual, "contas").as_num() }
    }
    fn snapshot(&mut self) -> Result<Js, String> {
        self.chamadas.push("snapshot");
        match num(campo(self.atual, "historico")) as usize {
            2 => Err("Arquivo de resumo inválido.".into()),
            i => Ok(self.historicos[i].clone()),
        }
    }
    fn hoje(&mut self) -> Option<Dia> {
        Some(self.hoje)
    }
    fn gravar(&mut self, caminho: &str, csv: &str) -> Result<(), String> {
        self.chamadas.push("gravar");
        if campo(self.atual, "falha").truthy() {
            return Err("disco".into());
        }
        self.escritos.push(Js::Arr(vec![caminho.into(), csv.into()]));
        Ok(())
    }
}

#[test]
fn mesmas_chamadas_saidas_e_arquivos() {
    let f = fixture(include_str!("fixtures/history_command.json"));
    let historicos = lista(&f, "historicos");
    let mut gravados = 0;
    for (n, c) in lista(&f, "casos").iter().enumerate() {
        let onde = format!("caso {n}");
        let mut tela = Tela {
            atual: campo(c, "antes"),
            historicos,
            permitido: campo(c, "permitido").truthy(),
            hoje: Dia::de_chave(texto(campo(&f, "hoje"))).unwrap(),
            chamadas: Vec::new(),
            escritos: Vec::new(),
        };
        let valor = lista(c, "valor").first();
        let mut dialogo = Js::Null;
        let saida = iniciar(texto(campo(c, "comando")), valor, &mut tela).and_then(|passo| match passo {
            Passo::Visao(v) => Ok(v.para_js()),
            Passo::Escolher { dialogo: d, privado_antes } => {
                let extensoes = Js::Arr(d.extensoes.iter().map(|&e| e.into()).collect());
                let filtro = Js::obj([("name", d.filtro_nome.into()), ("extensions", extensoes)]);
                dialogo = Js::obj([
                    ("title", d.titulo.into()),
                    ("defaultPath", d.caminho_padrao.into()),
                    ("filters", Js::Arr(vec![filtro])),
                ]);
                tela.chamadas.push("dialogo");
                tela.atual = campo(c, "durante");
                let e = campo(c, "escolha");
                let escolha = Escolha {
                    cancelado: e.get("canceled").is_some_and(Js::truthy),
                    caminho: e.get("filePath").and_then(Js::as_str).map(str::to_string),
                };
                concluir(privado_antes, &escolha, &mut tela).map(Js::Bool)
            }
        });
        let (saida, erro) = match saida {
            Ok(v) => (v, Js::Null),
            Err(e) => (Js::Null, Js::Str(e)),
        };
        igual(&erro, campo(c, "erro"), &onde);
        igual(&saida, campo(c, "saida"), &onde);
        igual(&dialogo, campo(c, "dialogo"), &onde);
        igual(&Js::Arr(tela.chamadas.iter().map(|&s| s.into()).collect()), campo(c, "chamadas"), &onde);
        gravados += tela.escritos.len();
        igual(&Js::Arr(tela.escritos), campo(c, "escritos"), &onde);
    }
    assert!(gravados >= 15, "{gravados}");
}
