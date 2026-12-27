//! Caminhos como texto, com as regras do `node:path` dos dois sistemas (iguais em qualquer
//! compilação). Só caminhos absolutos: o que dependeria da pasta atual do processo é recusado, e
//! também os caminhos de dispositivo do Windows (`\\?\`, `\\.\`).

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Estilo {
    Posix,
    Windows,
}

impl Estilo {
    pub const NATIVO: Estilo = if cfg!(windows) { Estilo::Windows } else { Estilo::Posix };

    pub fn separador(self) -> char {
        if self == Estilo::Windows { '\\' } else { '/' }
    }

    fn barra(self, c: char) -> bool {
        c == '/' || (self == Estilo::Windows && c == '\\')
    }

    /// Raiz já normalizada (com a barra final) e o que vem depois dela.
    fn raiz(self, p: &str) -> Option<(String, &str)> {
        if self == Estilo::Posix {
            return p.strip_prefix('/').map(|resto| ("/".to_string(), resto));
        }
        let b = p.as_bytes();
        if b.len() >= 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && self.barra(b[2] as char) {
            return Some((format!("{}\\", &p[..2]), &p[3..]));
        }
        // \\servidor\compartilhamento
        let resto = p.strip_prefix(|c| self.barra(c))?.strip_prefix(|c| self.barra(c))?;
        let (servidor, resto) = resto.split_once(|c| self.barra(c))?;
        let resto = resto.trim_start_matches(|c| self.barra(c));
        let (compartilhamento, resto) = resto.split_once(|c| self.barra(c)).unwrap_or((resto, ""));
        if servidor.is_empty() || servidor == "?" || servidor == "." || compartilhamento.is_empty() {
            return None;
        }
        Some((format!("\\\\{servidor}\\{compartilhamento}\\"), resto))
    }

    /// Raiz e nomes de um caminho absoluto, já sem `.`, `..` e barras repetidas.
    pub fn partes(self, p: &str) -> Option<(String, Vec<&str>)> {
        let (raiz, resto) = self.raiz(p)?;
        let mut nomes = Vec::new();
        for nome in resto.split(|c| self.barra(c)) {
            match nome {
                "" | "." => {}
                ".." => {
                    nomes.pop();
                }
                _ => nomes.push(nome),
            }
        }
        Some((raiz, nomes))
    }

    /// `path.resolve(p)` de um caminho absoluto.
    pub fn resolver(self, p: &str) -> Option<String> {
        let (raiz, nomes) = self.partes(p)?;
        Some(raiz + &nomes.join(&self.separador().to_string()))
    }

    /// `path.join(base, ...partes)` com `base` absoluta (sem a barra final que o `join` manteria).
    pub fn juntar(self, base: &str, partes: &[&str]) -> Option<String> {
        let mut p = base.to_string();
        self.raiz(base)?;
        for parte in partes {
            p.push(self.separador());
            p.push_str(parte);
        }
        self.resolver(&p)
    }

    /// `path.dirname` de um caminho já resolvido.
    pub fn pasta(self, p: &str) -> Option<String> {
        let (raiz, mut nomes) = self.partes(p)?;
        nomes.pop();
        Some(raiz + &nomes.join(&self.separador().to_string()))
    }

    /// `path.basename` de um caminho já resolvido; vazio na raiz.
    pub fn nome(self, p: &str) -> &str {
        self.partes(p).and_then(|(_, n)| n.last().copied()).unwrap_or("")
    }
}
