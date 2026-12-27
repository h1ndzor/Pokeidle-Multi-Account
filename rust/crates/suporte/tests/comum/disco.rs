#![allow(dead_code)]
//! O mesmo disco em memória de `disco-falso.cjs`.
use registro::js::Js;
use suporte::caminho::Estilo;
use suporte::extension_check::{Disco, Estado, FalhaDisco, Tipo};

#[derive(Clone)]
struct No {
    tipo: Tipo,
    texto: String,
    bytes: Vec<u8>,
    links: u64,
    tamanho: u64,
}

pub struct DiscoFalso {
    estilo: Estilo,
    nos: Vec<(String, No)>,
    falhas: Vec<(String, String, u32, u32)>,
    pub mudancas: Vec<Js>,
}

fn base64(t: &str) -> Vec<u8> {
    let (mut bits, mut n, mut s) = (0u32, 0, Vec::new());
    for b in t.bytes().filter(|b| *b != b'=') {
        bits = bits << 6 | b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/".iter().position(|c| *c == b).unwrap() as u32;
        n += 6;
        if n >= 8 {
            n -= 8;
            s.push((bits >> n) as u8);
        }
    }
    s
}

impl DiscoFalso {
    pub fn novo(estilo: Estilo, arvore: &Js, falhas: Option<&Js>) -> Self {
        let nos = arvore.as_arr().unwrap().iter().map(|item| {
            let (p, n) = (item.as_arr().unwrap()[0].as_str().unwrap(), &item.as_arr().unwrap()[1]);
            let tipo = match n.get("t").and_then(Js::as_str) {
                Some("d") => Tipo::Pasta,
                Some("f") => Tipo::Arquivo,
                Some("l") => Tipo::Link,
                _ => Tipo::Outro,
            };
            let b = n.get("b").and_then(Js::as_str);
            let texto = b.or(n.get("c").and_then(Js::as_str)).unwrap_or("").to_string();
            let bytes = if b.is_some() { base64(&texto) } else { texto.clone().into_bytes() };
            let numero = |k: &str, d: u64| n.get(k).and_then(Js::as_num).map_or(d, |x| x as u64);
            (p.to_string(), No { tipo, links: numero("n", 1), tamanho: numero("z", bytes.len() as u64), texto, bytes })
        });
        let falhas = falhas.and_then(Js::as_arr).unwrap_or(&[]).iter().map(|f| {
            let t = |k: &str| f.get(k).and_then(Js::as_str).unwrap().to_string();
            (t("op"), t("p"), f.get("n").and_then(Js::as_num).unwrap() as u32, 0)
        });
        DiscoFalso { estilo, nos: nos.collect(), falhas: falhas.collect(), mudancas: Vec::new() }
    }

    pub fn arvore(&self) -> Js {
        let mut v: Vec<(&String, String)> = self.nos.iter().map(|(p, n)| (p, match n.tipo {
            Tipo::Pasta => "d".into(),
            Tipo::Arquivo => format!("f:{}", n.texto),
            Tipo::Link => "l".into(),
            Tipo::Outro => "o".into(),
        })).collect();
        v.sort_by_key(|(p, _)| p.encode_utf16().collect::<Vec<_>>());
        Js::Arr(v.into_iter().map(|(p, t)| Js::Arr(vec![p.as_str().into(), t.into()])).collect())
    }

    fn falhar(&mut self, op: &str, p: &str) -> Result<(), FalhaDisco> {
        for f in self.falhas.iter_mut().filter(|f| f.0 == op && f.1 == p) {
            f.3 += 1;
            if f.3 == f.2 {
                return Err(FalhaDisco::Outra);
            }
        }
        Ok(())
    }

    fn no(&self, p: &str) -> Result<&No, FalhaDisco> {
        self.nos.iter().find(|(k, _)| k == p).map(|(_, n)| n).ok_or(FalhaDisco::NaoExiste)
    }

    fn dentro(&self, p: &str, k: &str) -> bool {
        k == p || k.strip_prefix(p).is_some_and(|r| p.ends_with(self.estilo.separador()) || r.starts_with(self.estilo.separador()))
    }

    pub fn existe(&self, p: &str) -> bool {
        self.no(p).is_ok()
    }

    /// Põe (ou troca) um item vazio desse tipo, como faria outro programa no meio da operação.
    pub fn virar(&mut self, p: &str, tipo: Tipo) {
        self.por(p.to_string(), No { tipo, texto: String::new(), bytes: Vec::new(), links: 1, tamanho: 0 });
    }

    fn por(&mut self, p: String, n: No) {
        match self.nos.iter_mut().find(|(k, _)| *k == p) {
            Some(x) => x.1 = n,
            None => self.nos.push((p, n)),
        }
    }
}

impl Disco for DiscoFalso {
    fn estado(&mut self, p: &str) -> Result<Estado, FalhaDisco> {
        self.falhar("lstat", p)?;
        self.no(p).map(|n| Estado { tipo: n.tipo, links: n.links, tamanho: n.tamanho })
    }
    fn listar(&mut self, p: &str) -> Result<Vec<String>, FalhaDisco> {
        self.falhar("readdir", p)?;
        if self.no(p)?.tipo != Tipo::Pasta {
            return Err(FalhaDisco::Outra);
        }
        let e = self.estilo;
        Ok(self.nos.iter().filter(|(k, _)| k != p && e.pasta(k).as_deref() == Some(p)).map(|(k, _)| e.nome(k).to_string()).collect())
    }
    fn ler(&mut self, p: &str, _maximo: u64) -> Result<Vec<u8>, FalhaDisco> {
        self.falhar("read", p)?;
        let n = self.no(p)?;
        if n.tipo == Tipo::Arquivo { Ok(n.bytes.clone()) } else { Err(FalhaDisco::Outra) }
    }
}

impl suporte::rotom_sniper::DiscoEscrita for DiscoFalso {
    fn criar_pasta(&mut self, p: &str) -> Result<(), FalhaDisco> {
        self.falhar("mkdir", p)?;
        match self.no(p) {
            Ok(n) if n.tipo == Tipo::Pasta => return Ok(()),
            Ok(_) => return Err(FalhaDisco::Outra),
            Err(_) => {}
        }
        let acima = self.estilo.pasta(p).unwrap();
        if !self.existe(&acima) {
            self.criar_pasta(&acima)?;
        }
        self.por(p.to_string(), No { tipo: Tipo::Pasta, texto: String::new(), bytes: Vec::new(), links: 1, tamanho: 0 });
        Ok(())
    }
    fn remover_tudo(&mut self, p: &str) -> Result<(), FalhaDisco> {
        self.falhar("rm", p)?;
        if self.existe(p) {
            self.mudancas.push(Js::Arr(vec!["rm".into(), p.into()]));
        }
        let ficam = std::mem::take(&mut self.nos).into_iter().filter(|(k, _)| !self.dentro(p, k)).collect();
        self.nos = ficam;
        Ok(())
    }
    fn renomear(&mut self, de: &str, para: &str) -> Result<(), FalhaDisco> {
        self.falhar("rename", de)?;
        self.no(de)?;
        if self.nos.iter().any(|(k, _)| k != para && self.dentro(para, k)) {
            return Err(FalhaDisco::Outra);
        }
        self.mudancas.push(Js::Arr(vec!["rename".into(), de.into(), para.into()]));
        let (vao, ficam): (Vec<_>, Vec<_>) = std::mem::take(&mut self.nos).into_iter().partition(|(k, _)| self.dentro(de, k));
        self.nos = ficam;
        for (k, n) in vao {
            self.por(format!("{para}{}", &k[de.len()..]), n);
        }
        Ok(())
    }
    fn copiar_arquivo(&mut self, de: &str, para: &str) -> Result<(), FalhaDisco> {
        self.falhar("copy", de)?;
        let n = No { links: 1, ..self.no(de)?.clone() };
        self.por(para.to_string(), n);
        Ok(())
    }
}

/// O disco falso com um gancho antes e depois de cada operação: `(disco, operação, caminho, depois)`.
/// O gancho pode mudar o disco; `true` antes da operação faz ela falhar.
pub struct Vigiado<F: FnMut(&mut DiscoFalso, &str, &str, bool) -> bool> {
    pub d: DiscoFalso,
    pub gancho: F,
}

impl<F: FnMut(&mut DiscoFalso, &str, &str, bool) -> bool> Vigiado<F> {
    fn fazer<T>(&mut self, op: &str, p: &str, f: impl FnOnce(&mut DiscoFalso) -> Result<T, FalhaDisco>) -> Result<T, FalhaDisco> {
        if (self.gancho)(&mut self.d, op, p, false) {
            return Err(FalhaDisco::Outra);
        }
        let r = f(&mut self.d);
        (self.gancho)(&mut self.d, op, p, true);
        r
    }
}

impl<F: FnMut(&mut DiscoFalso, &str, &str, bool) -> bool> Disco for Vigiado<F> {
    fn estado(&mut self, p: &str) -> Result<Estado, FalhaDisco> {
        self.fazer("lstat", p, |d| d.estado(p))
    }
    fn listar(&mut self, p: &str) -> Result<Vec<String>, FalhaDisco> {
        self.fazer("readdir", p, |d| d.listar(p))
    }
    fn ler(&mut self, p: &str, maximo: u64) -> Result<Vec<u8>, FalhaDisco> {
        self.fazer("read", p, |d| d.ler(p, maximo))
    }
}

impl<F: FnMut(&mut DiscoFalso, &str, &str, bool) -> bool> suporte::rotom_sniper::DiscoEscrita for Vigiado<F> {
    fn criar_pasta(&mut self, p: &str) -> Result<(), FalhaDisco> {
        self.fazer("mkdir", p, |d| d.criar_pasta(p))
    }
    fn remover_tudo(&mut self, p: &str) -> Result<(), FalhaDisco> {
        self.fazer("rm", p, |d| d.remover_tudo(p))
    }
    fn renomear(&mut self, de: &str, para: &str) -> Result<(), FalhaDisco> {
        self.fazer("rename", de, |d| d.renomear(de, para))
    }
    fn copiar_arquivo(&mut self, de: &str, para: &str) -> Result<(), FalhaDisco> {
        self.fazer("copy", de, |d| d.copiar_arquivo(de, para))
    }
}
