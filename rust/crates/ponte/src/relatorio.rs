//! Relatório flutuante: o que ele mostra e onde a janela fica (`src/report.js`, `miniWidth` de `src/mini-report.js` e
//! `openReport`/`changeMiniReport` de `src/main.js`). Quem cria a janela é `rust/app`.
use crate::js::{numero, sim};
use serde_json::{json, Value};

/// Altura da faixa mini.
pub const ALTURA_MINI: f64 = 28.0;
/// Menor e maior tamanho do relatório normal: (largura, altura).
pub const MENOR: (f64, f64) = (260.0, 160.0);
pub const MAIOR: (f64, f64) = (520.0, 640.0);
const PADRAO: (f64, f64) = (300.0, 260.0);

/// Lugar da janela inteira, com a moldura, em pixels independentes da escala da tela.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Lugar {
    pub x: f64,
    pub y: f64,
    pub largura: f64,
    pub altura: f64,
}

impl Lugar {
    fn valor(self) -> Value {
        json!({ "x": numero(self.x), "y": numero(self.y), "width": numero(self.largura), "height": numero(self.altura) })
    }

    /// Como vai para `reportBounds`: a marca `mini` separa o tamanho salvo de cada modo.
    pub(crate) fn salvo(self, mini: bool) -> Value {
        let mut v = self.valor();
        v["mini"] = mini.into();
        v
    }
}

/// `Math.round`: a metade sobe.
fn arredondar(x: f64) -> f64 {
    (x + 0.5).floor()
}

/// `miniWidth`: acompanha os lugares da grade.
fn largura_mini(contas: usize) -> f64 {
    (126.0 + contas.min(4) as f64 * 140.0).max(260.0)
}

/// `normalizeBounds`. Cada área é `[x, y, largura, altura]` sem a barra de tarefas, com a tela principal na frente. A janela
/// nunca fica fora de uma tela ligada: sem lugar salvo que sirva, vai para o canto de cima, à direita, da principal.
///
/// Diferença de propósito para o app atual: o monitor é o que a janela ocupava com o tamanho **salvo**. O `report.js` usa o
/// tamanho novo, e a troca de modo perto da borda levava a janela para o monitor vizinho.
pub fn normalizar(salvo: &Value, areas: &[[f64; 4]], mini: bool, contas: usize) -> Lugar {
    let mesmo_modo = sim(&salvo["mini"]) == mini;
    let medida = |k: &str, padrao: f64, menor: f64, maior: f64| salvo[k].as_f64().filter(|_| mesmo_modo).map_or(padrao, |n| arredondar(n).clamp(menor, maior));
    let (largura, altura) = if mini {
        (largura_mini(contas), ALTURA_MINI)
    } else {
        (medida("width", PADRAO.0, MENOR.0, MAIOR.0), medida("height", PADRAO.1, MENOR.1, MAIOR.1))
    };
    let inteiro = |k: &str| salvo[k].as_f64().filter(|n| n.fract() == 0.0);
    let posicao = inteiro("x").zip(inteiro("y"));
    let ocupava = |k: &str, padrao: f64| salvo[k].as_f64().filter(|n| *n > 0.0).unwrap_or(padrao);
    let (era_larga, era_alta) = (ocupava("width", largura), ocupava("height", altura));
    let achada = posicao.and_then(|(x, y)| areas.iter().find(|[ax, ay, al, aa]| x < ax + al && x + era_larga > *ax && y < ay + aa && y + era_alta > *ay));
    let &[ax, ay, al, aa] = achada.or(areas.first()).unwrap_or(&[0.0, 0.0, largura, altura]);
    // Na faixa, a largura calculada também cede para um monitor estreito.
    let (largura, altura) = if mini { (largura.min(al), altura.min(aa)) } else { (largura, altura) };
    match posicao.filter(|_| achada.is_some()) {
        Some((x, y)) => Lugar { x: ax.max(x.min(ax + al - largura)), y: ay.max(y.min(ay + aa - altura)), largura, altura },
        None => Lugar { x: ax + (al - largura).max(0.0), y: ay, largura, altura },
    }
}

/// `totalMb` de `reportOf`: sem medida é nulo, nunca zero.
pub(crate) fn total_mb(uso: &Value) -> Value {
    uso["total"]["memory"].as_f64().filter(|mb| *mb >= 0.0).map_or(Value::Null, |mb| numero(arredondar(mb)))
}

/// O relatório aberto.
#[derive(Default)]
pub(crate) struct Aberto {
    /// Onde a janela está agora; None até ela contar.
    pub lugar: Option<Lugar>,
    /// Quando gravar o lugar novo: arrastar gera dezenas de avisos.
    pub gravar_em: Option<f64>,
}
