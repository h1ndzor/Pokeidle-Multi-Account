//! Lugar das janelas com monitores de escalas diferentes. O lugar guardado usa pixels independentes da escala, e a mesma
//! coordenada não pode servir para dois monitores: cada um mantém a origem em pixels da tela, e a escala dele divide só o
//! tamanho e a distância até essa origem. Dividir a origem também poria um monitor por cima do outro.
use crate::relatorio::Lugar;

/// Um monitor, em pixels da tela.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Monitor {
    pub origem: (f64, f64),
    pub tamanho: (f64, f64),
    /// Sem a barra de tarefas: `[x, y, largura, altura]`.
    pub trabalho: [f64; 4],
    pub escala: f64,
}

impl Monitor {
    /// Do ponto da tela para o guardado.
    fn guardar(&self, (x, y): (f64, f64)) -> (f64, f64) {
        (self.origem.0 + (x - self.origem.0) / self.escala, self.origem.1 + (y - self.origem.1) / self.escala)
    }

    /// Do ponto guardado para o da tela.
    fn na_tela(&self, (x, y): (f64, f64)) -> (f64, f64) {
        (self.origem.0 + (x - self.origem.0) * self.escala, self.origem.1 + (y - self.origem.1) * self.escala)
    }

    fn area(&self) -> [f64; 4] {
        let [x, y, largura, altura] = self.trabalho;
        let (x, y) = self.guardar((x, y));
        [x.round(), y.round(), (largura / self.escala).round(), (altura / self.escala).round()]
    }
}

/// Quanto da janela está neste retângulo.
fn dentro(l: &Lugar, [x, y, largura, altura]: [f64; 4]) -> f64 {
    let comum = |a: f64, b: f64, c: f64, d: f64| ((a + b).min(c + d) - a.max(c)).max(0.0);
    comum(l.x, l.largura, x, largura) * comum(l.y, l.altura, y, altura)
}

/// Os monitores ligados, com o principal na frente.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Monitores(pub Vec<Monitor>);

impl Monitores {
    /// Área de trabalho de cada um, nas coordenadas do lugar guardado.
    pub fn areas(&self) -> Vec<[f64; 4]> {
        self.0.iter().map(Monitor::area).collect()
    }

    /// O que contém a maior parte da janela, como o Windows decide; sem nenhum, o principal.
    fn maior(&self, l: &Lugar, retangulo: impl Fn(&Monitor) -> [f64; 4]) -> Option<usize> {
        let partes = self.0.iter().map(|m| dentro(l, retangulo(m)));
        let melhor = partes.enumerate().fold((0, 0.0), |melhor, (i, parte)| if parte > melhor.1 { (i, parte) } else { melhor });
        (!self.0.is_empty()).then_some(melhor.0)
    }

    /// Canto da janela em pixels da tela, para um lugar guardado. Sem monitor conhecido não há conta a fazer.
    pub fn na_tela(&self, l: &Lugar) -> Option<(i32, i32)> {
        let inteiro = |m: &Monitor| [m.origem.0, m.origem.1, m.tamanho.0 / m.escala, m.tamanho.1 / m.escala];
        let (x, y) = self.0[self.maior(l, inteiro)?].na_tela((l.x, l.y));
        Some((x.round() as i32, y.round() as i32))
    }

    /// O contrário: `l` é a janela inteira em pixels da tela. As áreas vêm com o monitor dela na frente: a borda invisível do
    /// Windows invade o vizinho, e a primeira área que toca na janela é a que vale.
    pub fn guardar(&self, l: &Lugar) -> Option<(Lugar, Vec<[f64; 4]>)> {
        let i = self.maior(l, |m| [m.origem.0, m.origem.1, m.tamanho.0, m.tamanho.1])?;
        let m = &self.0[i];
        let (x, y) = m.guardar((l.x, l.y));
        let mut areas = self.areas();
        areas[..=i].rotate_right(1);
        Some((Lugar { x: x.round(), y: y.round(), largura: l.largura / m.escala, altura: l.altura / m.escala }, areas))
    }
}
