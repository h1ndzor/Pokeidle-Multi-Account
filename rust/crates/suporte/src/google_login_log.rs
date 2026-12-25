//! Porta de `src/google-login-log.js`: conta os "Erro 400" do login do Google por conta e avisa no
//! registro no máximo uma vez a cada dez minutos. O endereço nunca vai para o registro.
use crate::Log;
use std::collections::HashMap;

const INTERVALO: f64 = 10.0 * 60.0 * 1000.0;

fn login_do_google(endereco: &str) -> bool {
    regras::jsurl::parse(endereco).is_ok_and(|u| u.protocol == "https:" && u.hostname == "accounts.google.com" && u.port.is_empty())
}

/// `/error\s*400/i`.
fn titulo_de_erro(titulo: &str) -> bool {
    let t: Vec<char> = titulo.chars().map(|c| c.to_ascii_lowercase()).collect();
    (0..t.len()).any(|p| {
        t[p..].starts_with(&['e', 'r', 'r', 'o', 'r']) && {
            let i = p + 5 + t[p + 5..].iter().take_while(|c| registro::js::espaco(**c)).count();
            t[i..].starts_with(&['4', '0', '0'])
        }
    })
}

/// Uma página vigiada (o `wc` do JS). Página nova da mesma conta: novo [`Pagina`], mesma contagem.
pub struct Pagina {
    id: i64,
    contada: bool,
}

/// `createGoogleLoginLog(log, now)`: a contagem é por conta, durante a execução do app.
#[derive(Default)]
pub struct LoginGoogle {
    contas: HashMap<i64, (u64, f64)>,
}

impl LoginGoogle {
    pub fn new() -> Self {
        Self::default()
    }

    /// `watch(id, wc)`.
    pub fn vigiar(&self, id: i64) -> Pagina {
        Pagina { id, contada: false }
    }

    /// Evento `did-navigate`.
    pub fn navegou(&mut self, log: &mut dyn Log, agora: f64, pagina: &mut Pagina, endereco: &str, status: i64) {
        pagina.contada = false;
        if status == 400 {
            self.contar(log, agora, pagina, endereco);
        }
    }

    /// Evento `page-title-updated`, com o endereço atual da página.
    pub fn titulo(&mut self, log: &mut dyn Log, agora: f64, pagina: &mut Pagina, titulo: &str, endereco: &str) {
        if titulo_de_erro(titulo) {
            self.contar(log, agora, pagina, endereco);
        }
    }

    fn contar(&mut self, log: &mut dyn Log, agora: f64, pagina: &mut Pagina, endereco: &str) {
        if pagina.contada || !login_do_google(endereco) {
            return;
        }
        pagina.contada = true; // A resposta e o título podem sinalizar a mesma página.
        let (total, proximo) = self.contas.entry(pagina.id).or_insert((0, 0.0));
        *total += 1;
        if agora < *proximo {
            return;
        }
        *proximo = agora + INTERVALO;
        log.warn("google", &format!("Login do Google devolveu Erro 400 na Conta {} (total na sessão: {total})", pagina.id + 1));
    }
}
