//! Onde fica cada webview (`layout()` de `src/main.js`), em pixels independentes da escala da tela.
//! O que não aparece vai para fora da área visível em vez de ser escondido: esconder uma webview faria o navegador
//! reduzir o ritmo do jogo.
use crate::js::sim;
use crate::nucleo::{Nucleo, CONTAS};
use crate::telas::Tela;
use serde_json::{json, Value};
use util::{light_mode, ui_layout};

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Area {
    pub x: f64,
    pub y: f64,
    pub largura: f64,
    pub altura: f64,
}

/// Posição de cada webview; `None` = fora da área visível.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Desenho {
    pub contas: [Option<Area>; CONTAS],
    pub telas: Vec<(Tela, Option<Area>)>,
}

/// Como reabrir a janela principal.
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct JanelaSalva {
    /// Só quando a posição ainda cai numa tela ligada.
    pub posicao: Option<(f64, f64)>,
    pub tamanho: Option<(f64, f64)>,
    pub maximizada: bool,
}

fn area(v: &Value) -> Option<Area> {
    let n = |k: &str| v[k].as_f64();
    let a = Area { x: n("x")?, y: n("y")?, largura: n("width")?, altura: n("height")? };
    (a.largura > 0.0 && a.altura > 0.0).then_some(a)
}

impl Nucleo {
    /// Contas que mostram o jogo e contas que viram cartão no modo leve.
    pub(crate) fn plano_leve(&self) -> (Vec<usize>, Vec<usize>) {
        let abertas: Vec<usize> = (0..CONTAS).filter(|&i| self.contas[i].aberta).collect();
        let plano = light_mode::plan_grid(&json!({
            "light": self.config["lightMode"], "order": self.ordem(), "enabled": abertas, "focus": self.ultima, "pinned": self.config["lightPinned"],
        }));
        let lista = |k: &str| plano[k].as_array().into_iter().flatten().filter_map(crate::js::conta).collect();
        (lista("draw"), lista("cards"))
    }

    /// Janela larga o bastante para o trilho aberto?
    pub(crate) fn compacta(&self) -> bool {
        self.tamanho.0 < ui_layout::COMPACT_WIDTH as f64
    }

    pub fn desenho(&self) -> Desenho {
        let (largura, altura) = self.tamanho;
        let mut d = Desenho::default();
        if self.bloqueado() {
            let tudo = Some(Area { x: 0.0, y: 0.0, largura, altura });
            d.telas = Tela::DA_JANELA.map(|t| (t, tudo.filter(|_| t == Tela::Bloqueio))).into();
            return d;
        }
        let mut cartoes = [None; CONTAS];
        let aberto = self.assistente || self.paleta || self.pagina != "contas" || self.menu.is_some();
        let q = ui_layout::frame(&json!({
            "width": largura, "height": altura, "headerHidden": self.barra_oculta, "settingsOpen": aberto, "collapsed": self.config["rail"]["collapsed"],
        }));
        let conteudo = &q["content"];
        let ordem = self.ordem();
        let (desenhar, cartao) = self.plano_leve();
        for i in (0..CONTAS).filter(|&i| self.contas[i].aberta) {
            match self.selecionada {
                Some(s) if s != i => {}
                Some(_) if self.barra_oculta => d.contas[i] = area(conteudo),
                Some(_) => {
                    let r = ui_layout::focus_rects(conteudo, &self.config["focusColumn"]["collapsed"]);
                    d.contas[i] = area(&r["game"]);
                    cartoes[i] = area(&r["column"]);
                }
                None => {
                    let Some(posicao) = ordem.iter().position(|&x| x == i) else { continue };
                    let vaga = ui_layout::slot_rect(&json!({
                        "mode": self.config["viewMode"], "count": self.quantas(), "index": posicao,
                        "left": conteudo["x"], "top": conteudo["y"], "width": conteudo["width"], "height": conteudo["height"],
                    }));
                    let vaga = vaga.ok().as_ref().and_then(area);
                    if self.caidas[i].is_some() || cartao.contains(&i) {
                        cartoes[i] = vaga;
                    } else if desenhar.contains(&i) {
                        d.contas[i] = vaga;
                    }
                }
            }
        }
        let fixa = |x, y, largura, altura| Some(Area { x, y, largura, altura });
        let cabe = largura > 36.0 && altura > 36.0;
        for t in Tela::DA_JANELA {
            let onde = match t {
                Tela::Cartao(i) => cartoes[i],
                Tela::Trilho => area(&q["rail"]),
                Tela::Rodape => area(&q["status"]),
                Tela::Principal => area(&q["ui"]),
                Tela::Controles if cabe => fixa(largura - 36.0, 7.0, 30.0, 28.0),
                Tela::VoltarAoGrid if cabe && self.barra_oculta && self.selecionada.is_some() => fixa(0.0, 0.0, 36.0, 36.0),
                _ => None,
            };
            d.telas.push((t, onde));
        }
        d
    }

    /// Posição salva da janela, se ainda cair numa tela ligada; senão, só o tamanho.
    /// Cada monitor é a área de trabalho dele: `[x, y, largura, altura]`.
    pub fn janela_salva(&self, monitores: &[[f64; 4]]) -> JanelaSalva {
        let w = &self.config["window"];
        let Some(b) = area(&w["bounds"]) else { return JanelaSalva::default() };
        let aparece = monitores.iter().any(|[x, y, l, a]| b.x < x + l - 100.0 && b.x + b.largura > x + 100.0 && b.y < y + a - 50.0 && b.y + b.altura > *y);
        JanelaSalva { posicao: aparece.then_some((b.x, b.y)), tamanho: Some((b.largura, b.altura)), maximizada: sim(&w["maximized"]) }
    }
}
