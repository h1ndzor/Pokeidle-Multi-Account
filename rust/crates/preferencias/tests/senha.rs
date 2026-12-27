//! O scrypt de verdade contra o do Node. Refazer: `node tests/gerar-senha.cjs`.
mod comum;
use comum::*;
use preferencias::senha::derivar;

fn hex(b: &[u8]) -> String {
    b.iter().map(|b| format!("{b:02x}")).collect()
}

#[test]
fn vetores_do_node() {
    let dados = fixture(include_str!("fixtures/senha.json"));
    let vetores = lista(&dados, "vetores");
    assert_eq!(vetores.len(), 14);
    for v in vetores {
        let (senha, sal, hash) = (texto(v, "senha"), texto(v, "sal"), texto(v, "hash"));
        assert_eq!(derivar(senha, sal).map(|b| hex(&b)).as_deref(), Some(hash), "{senha}");
    }
}

/// O que muda a senha ou o sal muda o resultado, e sal que não é hexadecimal não vira conta nenhuma. A exceção é do próprio
/// scrypt e vale também no Node: um caractere zero no fim não conta. Nenhum teclado o digita.
#[test]
fn senha_e_sal_contam_inteiros() {
    let sal = "000102030405060708090a0b0c0d0e0f";
    let certa = derivar("ficticia-1", sal);
    assert!(certa.is_some());
    for outra in ["ficticia-2", "Ficticia-1", "ficticia-1 ", "ficticia-"] {
        assert_ne!(derivar(outra, sal), certa, "{outra:?}");
    }
    assert_eq!(derivar("ficticia-1\0", sal), certa);
    assert_ne!(derivar("ficticia-1", "000102030405060708090a0b0c0d0e0e"), certa);
    for ruim in ["0", "zz", "0é", "0x10"] {
        assert_eq!(derivar("ficticia-1", ruim), None, "{ruim}");
    }
}
