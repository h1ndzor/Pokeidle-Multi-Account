//! A conta da senha: `scryptSync(senha, Buffer.from(sal, 'hex'), 32, { N: 32768, r: 8, p: 1 })` de `src/password-lock.js`.
//! Só chama a biblioteca `scrypt` da RustCrypto. Vetores do Node em `tests/senha.rs`.
use crate::bloqueio::PARAMS;

/// `None`: o sal não é hexadecimal. O registro já foi conferido antes de chegar aqui, então é um erro de quem chama.
pub fn derivar(senha: &str, sal: &str) -> Option<[u8; 32]> {
    let sal = bytes(sal)?;
    let [n, r, p] = PARAMS.map(|(_, v)| v as u32);
    let ajustes = scrypt::Params::new(n.ilog2() as u8, r, p).ok()?;
    let mut saida = [0; 32];
    scrypt::scrypt(senha.as_bytes(), &sal, &ajustes, &mut saida).ok()?;
    Some(saida)
}

fn bytes(hex: &str) -> Option<Vec<u8>> {
    let digito = |b: u8| char::from(b).to_digit(16).map(|d| d as u8);
    if hex.len() % 2 != 0 {
        return None;
    }
    hex.as_bytes().chunks(2).map(|par| Some(digito(par[0])? << 4 | digito(par[1])?)).collect()
}
