//! Porta de `src/mobile-audit.js`: eventos do acesso pelo celular no registro. O identificador do
//! aparelho só indexa os até quatro pares ativos em memória; nunca entra no texto.
use crate::Log;
use remoto::mobile_auth::Auditoria;

fn texto(evento: &str) -> Option<&'static str> {
    Some(match evento {
        "on" => "Servidor ligado",
        "off" => "Servidor desligado",
        "open" => "Pareamento aberto",
        "approved" => "Pareamento aprovado",
        "denied" => "Pareamento negado",
        "timeout" => "Pareamento expirado",
        "first" => "Primeiro acesso",
        "count" => "Acessos no período",
        "refused" => "Recusas no período",
        "expired" => "Autorização expirada",
        "revoked" => "Autorização revogada",
        "action-asked" => "Ação pedida",
        "action-done" => "Ação aplicada",
        "action-denied" => "Ação negada",
        "action-expired" => "Ação expirada",
        "action-cancelled" => "Ação cancelada",
        "action-off" => "Ação recusada: opção desligada",
        _ => return None,
    })
}

struct Aparelho {
    id: String,
    numero: u32,
    visto: bool,
    acessos: u64,
}

/// `createMobileAudit({ appLog })`: uma instância por servidor.
pub struct MobileAudit<L: Log> {
    log: L,
    aparelhos: Vec<Aparelho>,
    ordinal: u32,
    recusas: u64,
}

impl<L: Log> MobileAudit<L> {
    pub fn new(log: L) -> Self {
        MobileAudit { log, aparelhos: Vec::new(), ordinal: 0, recusas: 0 }
    }

    pub fn log(&mut self) -> &mut L {
        &mut self.log
    }

    fn escrever(&mut self, evento: &str, numero: Option<u32>, detalhe: &str) {
        let Some(mut linha) = texto(evento).map(String::from) else { return };
        if let Some(n) = numero {
            linha.push_str(&format!(" · aparelho {n}"));
        }
        if !detalhe.is_empty() {
            linha.push_str(": ");
            linha.push_str(detalhe);
        }
        if matches!(evento, "refused" | "denied" | "action-denied" | "action-off" | "action-expired" | "action-cancelled") {
            self.log.warn("celular", &linha);
        } else {
            self.log.info("celular", &linha);
        }
    }

    fn contar(&mut self, numero: u32, acessos: u64) {
        if acessos > 0 {
            self.escrever("count", Some(numero), &acessos.to_string());
        }
    }

    /// `flush()`: escreve e zera as contagens do período.
    pub fn flush(&mut self) {
        let contagens: Vec<(u32, u64)> = self.aparelhos.iter_mut().map(|a| (a.numero, std::mem::take(&mut a.acessos))).collect();
        for (numero, acessos) in contagens {
            self.contar(numero, acessos);
        }
        if self.recusas > 0 {
            let n = std::mem::take(&mut self.recusas);
            self.escrever("refused", None, &n.to_string());
        }
    }

    /// `record(event, id, detail)`. O detalhe das ações é sempre o resumo fixo de `mobile-actions`.
    pub fn record(&mut self, evento: &str, id: Option<&str>, detalhe: Option<&str>) {
        let i = id.and_then(|id| self.aparelhos.iter().position(|a| a.id == id));
        let numero = i.map(|i| self.aparelhos[i].numero);
        match evento {
            "action-asked" | "action-done" | "action-denied" | "action-expired" | "action-cancelled" | "action-off" => {
                if let (Some(_), Some(detalhe)) = (numero, detalhe) {
                    self.escrever(evento, numero, detalhe);
                }
            }
            "off" => {
                self.flush();
                self.aparelhos.clear();
                self.escrever(evento, numero, "");
            }
            "on" | "open" | "denied" | "timeout" => self.escrever(evento, None, ""),
            "approved" => {
                let Some(id) = id.filter(|_| i.is_none() && self.aparelhos.len() < 4) else { return };
                self.ordinal += 1;
                self.aparelhos.push(Aparelho { id: id.into(), numero: self.ordinal, visto: false, acessos: 0 });
                self.escrever(evento, Some(self.ordinal), "");
            }
            "access" => {
                let Some(i) = i else { return };
                if !self.aparelhos[i].visto {
                    self.escrever("first", numero, "");
                }
                self.aparelhos[i].visto = true;
                self.aparelhos[i].acessos += 1;
            }
            "refused" => self.recusas += 1,
            "expired" | "revoked" => {
                let Some(i) = i else { return };
                let a = self.aparelhos.remove(i);
                self.contar(a.numero, a.acessos);
                self.escrever(evento, Some(a.numero), "");
            }
            _ => {}
        }
    }
}

impl<L: Log> Auditoria for MobileAudit<L> {
    fn registrar(&mut self, evento: &str, id: Option<&str>) {
        self.record(evento, id, None);
    }
}
