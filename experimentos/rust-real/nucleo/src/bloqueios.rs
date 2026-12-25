//! Sites bloqueados: o que guardar e como mostrar na hora. Só entra o NOME do site.
use std::collections::{BTreeMap, BTreeSet};

/// Nome do site e quantas vezes foi bloqueado numa conta.
pub type Bloqueados = BTreeMap<String, u64>;

const MAX_SITES: usize = 50;
/// Segundos (voltas do vigia) que o último bloqueio fica no título da janela.
const VOLTAS_NO_TITULO: u32 = 120;
const MAX_NO_AVISO: usize = 10;

pub fn registrar(b: &mut Bloqueados, site: String) {
    let chave = if b.len() < MAX_SITES || b.contains_key(&site) { site } else { "outros sites".into() };
    *b.entry(chave).or_default() += 1;
}

/// Compara as contas a cada volta e lembra o que ainda não foi mostrado.
#[derive(Default)]
pub struct Vigia {
    antes: Vec<Bloqueados>,
    avisados: BTreeSet<String>,
    pendentes: Vec<(usize, String)>,
    ultimo: Option<(usize, String)>,
    voltas: u32,
}

impl Vigia {
    /// Devolve true se algo foi bloqueado desde a volta anterior (mesmo um site repetido).
    pub fn olhar(&mut self, agora: Vec<Bloqueados>) -> bool {
        self.voltas = self.voltas.saturating_sub(1);
        self.antes.resize(agora.len(), Bloqueados::new());
        let mut novo = false;
        for (i, contas) in agora.iter().enumerate() {
            for (site, n) in contas {
                if self.antes[i].get(site) == Some(n) {
                    continue;
                }
                novo = true;
                self.ultimo = Some((i, site.clone()));
                self.voltas = VOLTAS_NO_TITULO;
                if self.avisados.insert(site.clone()) {
                    self.pendentes.push((i, site.clone()));
                }
            }
        }
        self.antes = agora;
        novo
    }

    pub fn titulo(&self, resto: &str) -> String {
        match &self.ultimo {
            Some((i, site)) if self.voltas > 0 => format!("SITE BLOQUEADO na Conta {}: {site} | TESTE em Rust | {resto}", i + 1),
            _ => format!("TESTE em Rust | {resto}"),
        }
    }

    /// Texto do aviso com os sites ainda não avisados (cada um só uma vez), ou None.
    pub fn aviso(&mut self) -> Option<String> {
        if self.pendentes.is_empty() {
            return None;
        }
        let novos = std::mem::take(&mut self.pendentes);
        let mut linhas: Vec<String> = novos.iter().take(MAX_NO_AVISO).map(|(i, s)| format!("Conta {}: {s}", i + 1)).collect();
        if novos.len() > MAX_NO_AVISO {
            linhas.push(format!("e mais {}", novos.len() - MAX_NO_AVISO));
        }
        Some(format!(
            "Este teste bloqueou um site que não está na lista dele:\n\n{}\n\n\
             Se você estava entrando na conta e a página não andou, foi por isso. Não é erro seu.\n\n\
             Anote só o nome acima e me mande. A lista completa fica no menu Ajuda > Ver sites bloqueados.",
            linhas.join("\n")
        ))
    }
}

/// Lista para o menu.
pub fn lista(contas: &[Bloqueados]) -> String {
    let linhas: Vec<String> = contas.iter().enumerate()
        .flat_map(|(i, b)| b.iter().map(move |(s, n)| format!("Conta {}: {s} ({n}x)", i + 1)))
        .collect();
    match linhas.len() {
        0 => "Nenhum site foi bloqueado desde que o programa abriu.".into(),
        n if n > 30 => format!("{}\n… e mais {}", linhas[..30].join("\n"), n - 30),
        _ => linhas.join("\n"),
    }
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::navegacao::{permite, site_para_relatorio, Politica};

    /// Os endereços que a pré-revisão viu travar sem explicação: continuam bloqueados e agora aparecem.
    #[test]
    fn login_bloqueado_aparece_so_com_o_nome() {
        let mut v = Vigia::default();
        let mut contas = vec![Bloqueados::new(); 4];
        assert!(!v.olhar(contas.clone()) && v.aviso().is_none());
        for u in ["https://accounts.youtube.com/accounts/SetSID?ssdc=SEGREDO", "https://accounts.google.com.br/accounts/SetSID?a=SEGREDO",
            "https://id.kick.com/oauth/authorize?code=SEGREDO", "https://myaccount.google.com/?SEGREDO", "https://ptb.discord.com/SEGREDO"] {
            assert!(!permite(&Politica::Conta, u), "{u}");
            let site = site_para_relatorio(u);
            registrar(&mut contas[1], site.clone());
            assert!(v.olhar(contas.clone()));
            let (titulo, aviso) = (v.titulo("ritmo"), v.aviso().unwrap());
            assert!(titulo.starts_with(&format!("SITE BLOQUEADO na Conta 2: {site} |")), "{titulo}");
            assert!(aviso.contains(&format!("Conta 2: {site}\n")) && !aviso.contains("SEGREDO") && !titulo.contains("SEGREDO"), "{aviso}");
        }
        assert!(lista(&contas).contains("Conta 2: id.kick.com (1x)"));
    }

    #[test]
    fn repetido_volta_ao_titulo_mas_nao_repete_o_aviso() {
        let mut v = Vigia::default();
        let mut contas = vec![Bloqueados::new(); 4];
        registrar(&mut contas[0], "a.com".into());
        v.olhar(contas.clone());
        assert!(v.aviso().is_some());
        for _ in 0..VOLTAS_NO_TITULO {
            assert!(!v.olhar(contas.clone()));
        }
        assert_eq!(v.titulo("x"), "TESTE em Rust | x");
        registrar(&mut contas[3], "a.com".into());
        assert!(v.olhar(contas.clone()));
        assert!(v.titulo("x").contains("Conta 4: a.com") && v.aviso().is_none());
    }

    #[test]
    fn muitos_sites_nao_somem_calados() {
        let mut v = Vigia::default();
        let mut b = Bloqueados::new();
        for n in 0..60 {
            registrar(&mut b, format!("s{n}.com"));
        }
        assert_eq!((b.len(), b["outros sites"]), (51, 10));
        v.olhar(vec![b.clone()]);
        assert!(v.aviso().unwrap().contains("e mais 41"));
        assert!(lista(&[b]).contains("e mais 21"));
    }
}
