//! O app pode fechar enquanto a janela do relatório está sendo criada em outra thread.
use ponte::vaga::Vaga;
use std::sync::{Arc, Barrier};

#[test]
fn janela_pronta_depois_do_fechamento_volta_para_quem_criou() {
    let v = Vaga::default();
    assert_eq!((v.guardar(1), v.ver(), v.tirar(), v.ver()), (Ok(()), Some(1), Some(1), None));
    // Fechar o relatório não impede abrir outro; fechar o app, sim.
    assert_eq!((v.guardar(2), v.encerrar()), (Ok(()), Some(2)));
    assert_eq!((v.guardar(3), v.ver(), v.encerrar()), (Err(3), None, None));
}

#[test]
fn em_qualquer_ordem_so_um_lado_fica_com_a_janela() {
    for _ in 0..2_000 {
        let (v, juntos) = (Arc::new(Vaga::default()), Arc::new(Barrier::new(2)));
        let (v2, j2) = (v.clone(), juntos.clone());
        let criou = std::thread::spawn(move || {
            j2.wait();
            v2.guardar(()).is_err()
        });
        juntos.wait();
        let no_fechamento = v.encerrar().is_some();
        assert!(criou.join().unwrap() ^ no_fechamento);
        assert_eq!(v.ver(), None);
    }
}
