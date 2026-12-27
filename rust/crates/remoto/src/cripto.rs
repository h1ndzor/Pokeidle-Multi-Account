//! Implementação de produção do trait [`Cripto`], com as bibliotecas da RustCrypto
//! (`p256`, `sha2`, `subtle`) e o sorteio do sistema (`rand` sobre `getrandom`).
//!
//! Nenhuma primitiva é escrita aqui: cada função só chama a biblioteca e traduz o resultado
//! para o que o `node:crypto` devolve nas chamadas de `src/mobile-auth.js`.
//! Comparação com o Node em `tests/cripto_real.rs` (vetores gerados por `tests/gerar-cripto.cjs`).
use crate::mobile_auth::Cripto;
use p256::ecdsa::signature::Verifier;
use p256::ecdsa::{Signature, VerifyingKey};
use p256::pkcs8::DecodePublicKey;
use rand::distr::{Distribution, Uniform};
use rand::rand_core::{TryRng, UnwrapErr};
use rand::rngs::SysRng;
use sha2::{Digest, Sha256};

/// Cripto de verdade para o acesso pelo celular.
///
/// - `chave_p256`: SPKI DER com `id-ecPublicKey` e curva `prime256v1`, ponto validado na curva.
/// - `verificar`: ECDSA P-256 com SHA-256, assinatura IEEE P1363 (`r ‖ s`, 64 bytes). Como o
///   OpenSSL do Node, aceita `s` alto (não normaliza); assinatura de outro tamanho, `r` ou `s`
///   zero ou fora da ordem dão `false`, nunca erro.
/// - Sorteios do sistema operacional. Se o sistema não der bytes, entra em pânico (no JS o
///   `randomBytes`/`randomInt` lançaria); nunca devolve bytes fracos.
#[derive(Clone, Copy, Debug, Default)]
pub struct CriptoReal;

impl Cripto for CriptoReal {
    type Chave = VerifyingKey;

    fn chave_p256(&mut self, der: &[u8]) -> Option<VerifyingKey> {
        // `from_public_key_der` confere o OID do algoritmo, o OID da curva e o ponto (na curva, não
        // infinito, coordenadas menores que p). Outra curva, outro tipo de chave ou DER ruim: `None`.
        VerifyingKey::from_public_key_der(der).ok()
    }

    fn sha256(&mut self, dados: &[u8]) -> [u8; 32] {
        Sha256::digest(dados).into()
    }

    fn verificar(&mut self, chave: &VerifyingKey, mensagem: &[u8], assinatura: &[u8]) -> Result<bool, ()> {
        // O Node devolve `false` (não lança) para tamanho errado e para `r`/`s` fora da faixa.
        let Ok(sig) = Signature::from_slice(assinatura) else { return Ok(false) };
        Ok(chave.verify(mensagem, &sig).is_ok())
    }

    fn inteiro_aleatorio(&mut self, limite: u32) -> u64 {
        // `Uniform::sample` é sem viés (método de Lemire com rejeição), como o `crypto.randomInt`.
        // Limite 0: o JS lança `RangeError`; aqui, pânico.
        let faixa = Uniform::new(0, limite).expect("crypto.randomInt: limite precisa ser maior que 0");
        faixa.sample(&mut UnwrapErr(SysRng)) as u64
    }

    fn bytes_aleatorios(&mut self, n: usize) -> Vec<u8> {
        sortear(n).expect("crypto.randomBytes: o sistema não forneceu bytes aleatórios")
    }
}

/// `n` bytes do sorteio do sistema, bons para segredo. None: o sistema não os deu; não há reserva mais fraca.
pub fn sortear(n: usize) -> Option<Vec<u8>> {
    let mut out = vec![0u8; n];
    SysRng.try_fill_bytes(&mut out).ok().map(|_| out)
}
