//! Janelas em monitores de escalas diferentes: abrir, reabrir e trocar de modo no monitor certo. O Windows é imitado por
//! uma regra só: a janela pertence ao monitor que contém a maior parte dela, em pixels da tela.
use ponte::monitores::{Monitor, Monitores};
use ponte::nucleo::Nucleo;
use ponte::relatorio::{normalizar, Lugar};
use ponte::telas::Tela;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};

/// Barra de tarefas embaixo, com 48 pixels na escala do monitor.
fn monitor(x: f64, y: f64, largura: f64, altura: f64, escala: f64) -> Monitor {
    Monitor { origem: (x, y), tamanho: (largura, altura), trabalho: [x, y, largura, altura - 48.0 * escala], escala }
}

/// O segundo monitor pode não ter barra de tarefas: a área de trabalho encosta na do vizinho.
fn sem_barra(m: Monitor) -> Monitor {
    Monitor { trabalho: [m.origem.0, m.origem.1, m.tamanho.0, m.tamanho.1], ..m }
}

/// (nome, monitores com o principal na frente)
fn mesas() -> Vec<(&'static str, Monitores)> {
    let principal = monitor(0.0, 0.0, 1920.0, 1080.0, 1.0);
    let m = |v: Vec<Monitor>| Monitores(v);
    vec![
        ("100% + 150% à direita", m(vec![principal, monitor(1920.0, 0.0, 3840.0, 2160.0, 1.5)])),
        ("100% + 125% à direita", m(vec![principal, monitor(1920.0, 0.0, 1920.0, 1080.0, 1.25)])),
        ("100% + 150% à esquerda", m(vec![principal, monitor(-3840.0, -300.0, 3840.0, 2160.0, 1.5)])),
        ("100% + 150% embaixo", m(vec![principal, monitor(0.0, 1080.0, 3840.0, 2160.0, 1.5)])),
        ("150% + 100% à direita", m(vec![monitor(0.0, 0.0, 3840.0, 2160.0, 1.5), monitor(3840.0, 200.0, 1920.0, 1080.0, 1.0)])),
        ("100% + 100%", m(vec![principal, monitor(1920.0, 0.0, 1920.0, 1080.0, 1.0)])),
        // Vizinhos encostados e na mesma escala lógica: aqui um tamanho maior alcança o outro monitor.
        ("100% + 100% à esquerda", m(vec![principal, monitor(-1920.0, 0.0, 1920.0, 1080.0, 1.0)])),
        ("150% + 100% à esquerda", m(vec![monitor(0.0, 0.0, 1920.0, 1080.0, 1.5), monitor(-1920.0, 0.0, 1920.0, 1080.0, 1.0)])),
        ("100% + 100% em cima", m(vec![principal, sem_barra(monitor(0.0, -1080.0, 1920.0, 1080.0, 1.0))])),
        ("150% + 100% em cima", m(vec![monitor(0.0, 0.0, 1920.0, 1080.0, 1.5), sem_barra(monitor(0.0, -1080.0, 1920.0, 1080.0, 1.0))])),
        ("100% + 150% + 200%", m(vec![principal, monitor(1920.0, 0.0, 3840.0, 2160.0, 1.5), monitor(5760.0, 0.0, 3840.0, 2160.0, 2.0)])),
    ]
}

/// A janela em pixels da tela, no monitor `i`.
fn janela(m: &Monitores, i: usize, (x, y): (i32, i32), (largura, altura): (f64, f64)) -> Lugar {
    Lugar { x: x.into(), y: y.into(), largura: largura * m.0[i].escala, altura: altura * m.0[i].escala }
}

/// Em que monitor a janela inteira cabe. Uma fora do lugar ou no meio de dois não está em nenhum.
fn onde(m: &Monitores, l: &Lugar) -> Option<usize> {
    m.0.iter().position(|m| {
        let [x, y, largura, altura] = m.trabalho;
        // Um pixel de folga: o lugar guardado é inteiro, e a escala não é.
        l.x >= x - 1.0 && l.y >= y - 1.0 && l.x + l.largura <= x + largura + 1.0 && l.y + l.altura <= y + altura + 1.0
    })
}

struct App(Nucleo, PathBuf);
impl App {
    fn novo(preferencias: Value) -> App {
        static PASTAS: AtomicU32 = AtomicU32::new(0);
        let pasta = std::env::temp_dir().join(format!("ponte-monitores-{}-{}", std::process::id(), PASTAS.fetch_add(1, Ordering::SeqCst)));
        std::fs::create_dir_all(&pasta).unwrap();
        std::fs::write(pasta.join("preferences.json"), preferencias.to_string()).unwrap();
        let mut n = Nucleo::abrir(&pasta, "0.1.0", Box::new(Parado));
        n.janela_medida(1360.0, 900.0);
        (0..4).for_each(|i| n.conta_pronta(i));
        App(n, pasta)
    }
    /// O que `rust/app` faz ao abrir o relatório: a janela em pixels da tela, no monitor em que ela cai.
    fn abrir_relatorio(&self, m: &Monitores) -> (Option<usize>, Lugar) {
        let (l, _) = self.0.lugar_do_relatorio(&m.areas());
        let canto = m.na_tela(&l).unwrap();
        let achado = (0..m.0.len()).find_map(|i| {
            let j = janela(m, i, canto, (l.largura, l.altura));
            (onde(m, &j) == Some(i)).then_some((Some(i), j))
        });
        achado.unwrap_or((None, l))
    }
    /// E o que ele faz quando a janela muda de lugar.
    fn mover(&mut self, m: &Monitores, na_tela: Lugar) {
        let (l, areas) = m.guardar(&na_tela).unwrap();
        self.0.relatorio_movido(l, &areas);
    }
    fn pedir(&mut self, t: Tela, nome: &str, v: Option<Value>) {
        self.0.comando(t, nome, v.as_ref()).unwrap();
    }
}
impl Drop for App {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.1);
    }
}
struct Parado;
impl ponte::nucleo::Mundo for Parado {
    fn agora(&self) -> f64 {
        1_766_600_000_000.0
    }
    fn mono(&self) -> f64 {
        0.0
    }
    fn fuso(&self) -> i32 {
        -180
    }
    fn sorteio(&mut self, n: usize) -> String {
        "0".repeat(n * 2)
    }
}

#[test]
fn cada_coordenada_guardada_serve_para_um_monitor_so() {
    for (nome, m) in mesas() {
        let a = m.areas();
        for (i, p) in a.iter().enumerate() {
            for q in &a[i + 1..] {
                let separados = p[0] + p[2] <= q[0] || q[0] + q[2] <= p[0] || p[1] + p[3] <= q[1] || q[1] + q[3] <= p[1];
                assert!(separados, "{nome}: {p:?} e {q:?}");
            }
        }
    }
}

#[test]
fn primeira_abertura_e_no_canto_do_principal() {
    for (nome, m) in mesas() {
        let (i, j) = App::novo(json!({})).abrir_relatorio(&m);
        assert_eq!(i, Some(0), "{nome}: {j:?}");
        let [x, y, largura, _] = m.0[0].trabalho;
        assert_eq!((j.x + j.largura, j.y), (x + largura, y), "{nome}");
    }
    // Os números da pré-revisão: 1920×1080 em 100% e um 4K em 150% à direita. Antes ia para x=2430, no outro monitor.
    let (_, m) = &mesas()[0];
    assert_eq!(m.areas(), [[0.0, 0.0, 1920.0, 1032.0], [1920.0, 0.0, 2560.0, 1392.0]]);
    let l = normalizar(&Value::Null, &m.areas(), false, 4);
    assert_eq!(m.na_tela(&l), Some((1620, 0)));
}

#[test]
fn reabrir_e_trocar_de_modo_ficam_no_mesmo_monitor_e_lugar() {
    let mut casos = 0;
    for (nome, m) in mesas() {
        for (i, alvo) in m.0.iter().enumerate() {
            let [ax, ay, al, aa] = alvo.trabalho;
            let (largura, altura) = (300.0 * alvo.escala, 260.0 * alvo.escala);
            // Uma grade do monitor inteiro, com os quatro cantos.
            for passo in 0..7 * 4 {
                let (cx, cy) = ((passo % 7) as f64 / 6.0, (passo / 7) as f64 / 3.0);
                let deixada = Lugar { x: (ax + (al - largura) * cx).round(), y: (ay + (aa - altura) * cy).round(), largura, altura };
                let mut a = App::novo(json!({}));
                a.pedir(Tela::Trilho, "report-toggle", None);
                a.mover(&m, deixada);
                a.0.fechar_relatorio();
                let ctx = format!("{nome}, monitor {i}: {deixada:?}");
                // Reabre no mesmo ponto: o lugar guardado é inteiro, e em 150% ou 200% isso vale até um pixel da tela.
                let (onde_abriu, j) = a.abrir_relatorio(&m);
                assert_eq!(onde_abriu, Some(i), "{ctx}");
                assert!((j.x - deixada.x).abs() <= 1.0 && (j.y - deixada.y).abs() <= 1.0, "{ctx} voltou em {j:?}");
                // Abrir e fechar de novo não faz a janela andar.
                a.pedir(Tela::Trilho, "report-toggle", None);
                a.mover(&m, j);
                a.0.fechar_relatorio();
                assert_eq!(a.abrir_relatorio(&m).1, j, "{ctx}");
                // Faixa mini e de volta.
                a.pedir(Tela::Trilho, "report-toggle", None);
                for mini in [true, false] {
                    let (_, antes) = a.abrir_relatorio(&m);
                    a.mover(&m, antes);
                    a.pedir(Tela::Relatorio, "report-mini", Some(json!(mini)));
                    let (onde_abriu, j) = a.abrir_relatorio(&m);
                    assert_eq!(onde_abriu, Some(i), "{ctx}, mini={mini}");
                    assert_eq!(j.altura, if mini { 28.0 } else { 260.0 } * alvo.escala, "{ctx}");
                }
                casos += 1;
            }
        }
    }
    assert_eq!(casos, 7 * 4 * 23);
}

/// O caminho contrário: a faixa, baixa e larga, vira a janela normal, alta e estreita, e volta.
#[test]
fn da_faixa_para_o_normal_fica_no_mesmo_monitor() {
    let mut casos = 0;
    for (nome, m) in mesas() {
        for (i, alvo) in m.0.iter().enumerate() {
            let [ax, ay, al, aa] = alvo.trabalho;
            let (largura, altura) = (686.0 * alvo.escala, 28.0 * alvo.escala);
            for passo in 0..5 * 5 {
                let (cx, cy) = ((passo % 5) as f64 / 4.0, (passo / 5) as f64 / 4.0);
                let deixada = Lugar { x: (ax + (al - largura) * cx).round(), y: (ay + (aa - altura) * cy).round(), largura, altura };
                let mut a = App::novo(json!({ "miniReport": true }));
                a.pedir(Tela::Trilho, "report-toggle", None);
                a.mover(&m, deixada);
                for mini in [false, true] {
                    a.pedir(Tela::Relatorio, "report-mini", Some(json!(mini)));
                    let (onde_abriu, j) = a.abrir_relatorio(&m);
                    assert_eq!(onde_abriu, Some(i), "{nome}, monitor {i}: {deixada:?}, mini={mini}");
                    a.mover(&m, j);
                }
                casos += 1;
            }
        }
    }
    assert_eq!(casos, 5 * 5 * 23);
}

/// Os números da revisão: secundário a 100% à esquerda, relatório encostado na borda do principal.
#[test]
fn faixa_encostada_no_principal_continua_no_monitor_da_esquerda() {
    for escala in [1.0, 1.5] {
        let m = Monitores(vec![monitor(0.0, 0.0, 1920.0, 1080.0, escala), monitor(-1920.0, 0.0, 1920.0, 1080.0, 1.0)]);
        let mut a = App::novo(json!({}));
        a.pedir(Tela::Trilho, "report-toggle", None);
        a.mover(&m, Lugar { x: -300.0, y: 100.0, largura: 300.0, altura: 260.0 });
        for (mini, largura, altura) in [(true, 686.0, 28.0), (false, 300.0, 260.0)] {
            a.pedir(Tela::Relatorio, "report-mini", Some(json!(mini)));
            let (i, j) = a.abrir_relatorio(&m);
            assert_eq!((i, j), (Some(1), Lugar { x: -686.0, y: 100.0, largura, altura }), "principal em {escala}, mini={mini}");
            a.mover(&m, j);
        }
    }
}

/// Sem mudar de modo, a faixa também cresce: uma conta a mais na grade não pode levá-la para o vizinho.
#[test]
fn faixa_que_cresce_com_as_contas_nao_muda_de_monitor() {
    let areas = [[0.0, 0.0, 1920.0, 1032.0], [-1920.0, 0.0, 1920.0, 1032.0]];
    let salvo = json!({ "x": -546, "y": 100, "width": 546, "height": 28, "mini": true });
    assert_eq!(normalizar(&salvo, &areas, true, 4), Lugar { x: -686.0, y: 100.0, largura: 686.0, altura: 28.0 });
}

#[test]
fn monitor_que_sumiu_leva_o_relatorio_para_o_canto_do_principal() {
    let principal = [0.0, 0.0, 1920.0, 1032.0];
    for mini in [false, true] {
        let salvo = json!({ "x": -300, "y": 100, "width": 300, "height": 260, "mini": false });
        let l = normalizar(&salvo, &[principal], mini, 4);
        assert_eq!((l.x + l.largura, l.y), (1920.0, 0.0), "mini={mini}");
    }
    // Arquivo sem o tamanho, ou com um que não serve: vale o do modo atual.
    for largura in [Value::Null, json!(0), json!(-5), json!("300")] {
        let salvo = json!({ "x": 100, "y": 50, "width": largura, "height": largura, "mini": false });
        assert_eq!(normalizar(&salvo, &[principal], false, 4).x, 100.0, "{largura}");
        assert_eq!(normalizar(&salvo, &[principal], true, 4).x, 100.0, "{largura}");
    }
}

#[test]
fn borda_que_invade_o_vizinho_nao_muda_o_monitor() {
    let (_, m) = &mesas()[0];
    // Encostada à esquerda do segundo monitor, com a borda invisível do Windows por cima do principal.
    let mut a = App::novo(json!({}));
    a.pedir(Tela::Trilho, "report-toggle", None);
    a.mover(m, Lugar { x: 1910.0, y: 300.0, largura: 450.0, altura: 390.0 });
    a.0.fechar_relatorio();
    let (i, j) = a.abrir_relatorio(m);
    assert_eq!((i, j.x, j.y), (Some(1), 1920.0, 300.0));
    // E à direita do principal, passando para o segundo.
    a.pedir(Tela::Trilho, "report-toggle", None);
    a.mover(m, Lugar { x: 1630.0, y: 300.0, largura: 300.0, altura: 260.0 });
    a.0.fechar_relatorio();
    assert_eq!((a.abrir_relatorio(m).0, a.abrir_relatorio(m).1.x), (Some(0), 1620.0));
}

#[test]
fn janela_principal_volta_ao_monitor_em_que_estava() {
    for (nome, m) in mesas() {
        for (i, alvo) in m.0.iter().enumerate() {
            let [ax, ay, al, aa] = alvo.trabalho;
            let (largura, altura) = (900.0 * alvo.escala, 600.0 * alvo.escala);
            // Também com um quarto da largura fora do monitor, dos dois lados.
            for cx in [-0.25, 0.0, 0.3, 0.5, 1.0, 1.25] {
                let x = if cx < 0.0 { ax + largura * cx } else if cx > 1.0 { ax + al - largura * 0.75 } else { ax + (al - largura) * cx };
                let deixada = Lugar { x: x.round(), y: (ay + (aa - altura) / 2.0).round(), largura, altura };
                let (l, _) = m.guardar(&deixada).unwrap();
                let mut a = App::novo(json!({}));
                a.0.guardar_janela(Some([l.x as i64, l.y as i64, l.largura.round() as i64, l.altura.round() as i64]), false);
                let s = a.0.janela_salva(&m.areas());
                let ((x, y), (largura, altura)) = (s.posicao.unwrap(), s.tamanho.unwrap());
                let (vx, vy) = m.na_tela(&Lugar { x, y, largura, altura }).unwrap();
                assert!((f64::from(vx) - deixada.x).abs() <= 1.0 && (f64::from(vy) - deixada.y).abs() <= 1.0, "{nome}, monitor {i}: {deixada:?} voltou em {vx},{vy}");
            }
        }
    }
}

#[test]
fn sem_monitor_conhecido_nao_ha_conta() {
    let l = Lugar { x: 1.0, y: 2.0, largura: 3.0, altura: 4.0 };
    assert_eq!((Monitores::default().na_tela(&l), Monitores::default().guardar(&l)), (None, None));
    // Fora de todos (monitor desligado): vale o principal.
    let (_, m) = &mesas()[0];
    assert_eq!(m.guardar(&Lugar { x: -9000.0, ..l }).unwrap().1, m.areas());
}
