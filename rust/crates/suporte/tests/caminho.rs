mod comum;
use comum::*;
use registro::js::Js;
use suporte::caminho::Estilo;

fn fixture() -> Js {
    Js::parse(include_str!("fixtures/caminho.json")).unwrap()
}

#[test]
fn caminhos_como_o_node() {
    for c in casos(&fixture(), "caminhos") {
        let e = if txt(c, "estilo") == "posix" { Estilo::Posix } else { Estilo::Windows };
        let p = txt(c, "p");
        let abs = e.resolver(p).unwrap_or_else(|| panic!("recusou {p}"));
        assert_eq!(abs, txt(c, "resolver"), "{p}");
        assert_eq!(e.pasta(&abs).unwrap(), txt(c, "pasta"), "{p}");
        assert_eq!(e.juntar(p, &["u/v", "../w"]).unwrap(), txt(c, "juntar"), "{p}");
        // Na raiz de um compartilhamento o `basename` do Node devolve o nome do compartilhamento; aqui, vazio.
        if e.pasta(&abs).unwrap() != abs {
            assert_eq!(e.nome(&abs), txt(c, "nome"), "{p}");
        }
    }
    for p in ["", "a/b", "C:", "C:x", "\\x", "/x", "\\\\srv", "\\\\srv\\", "\\\\?\\C:\\x", "\\\\.\\pipe\\x"] {
        assert_eq!(Estilo::Windows.resolver(p), None, "{p}");
    }
    assert_eq!(Estilo::Posix.resolver("a/b"), None);
}
