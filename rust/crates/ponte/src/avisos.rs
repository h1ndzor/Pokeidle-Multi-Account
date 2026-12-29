//! Avisos que a pessoa precisa VER: site bloqueado e conta que não abriu por falta de proteção. Como no app de teste
//! já revisado (experimentos/rust-real, 9b39f8c), saem no título da janela e numa mensagem. A barra das contas só tem
//! a dica do mouse e o texto do leitor de tela. Do site entra só o NOME.
use std::collections::BTreeSet;

/// Quanto tempo um site bloqueado fica no título e na dica da conta.
const PRAZO_MS: f64 = 120_000.0;
/// Uma página que pede sites sem parar não pode abrir mensagens sem parar.
const MAX_SITES: usize = 50;
const MAX_NA_MENSAGEM: usize = 10;

/// O aviso dado em `desde` já passou do prazo? Relógio que voltou no tempo também encerra.
pub(crate) fn venceu(desde: f64, agora: f64) -> bool {
    !(desde..desde + PRAZO_MS).contains(&agora)
}

#[derive(Default)]
pub(crate) struct Avisos {
    /// Sites que já tiveram mensagem: cada um ganha uma só.
    mostrados: BTreeSet<String>,
    sites: Vec<(usize, String)>,
    sem_protecao: BTreeSet<usize>,
    extensoes: BTreeSet<&'static str>,
    ultimo: Option<(usize, String, f64)>,
}

impl Avisos {
    pub fn site(&mut self, conta: usize, site: &str, agora: f64) {
        self.ultimo = Some((conta, site.into(), agora));
        let nome = if self.mostrados.len() < MAX_SITES || self.mostrados.contains(site) { site } else { "outros sites" };
        if self.mostrados.insert(nome.into()) {
            self.sites.push((conta, nome.into()));
        }
    }

    pub fn sem_protecao(&mut self, conta: usize) {
        self.sem_protecao.insert(conta);
    }

    pub fn extensao(&mut self, titulo: &'static str) {
        self.extensoes.insert(titulo);
    }

    pub fn vencer(&mut self, agora: f64) {
        self.ultimo.take_if(|(.., desde)| venceu(*desde, agora));
    }

    /// O aviso vem antes do nome do programa: numa janela estreita, o fim do título é que some.
    pub fn titulo(&self, programa: &str, sem_protecao: &[usize]) -> String {
        let mut partes = Vec::new();
        if let Some((conta, site, _)) = &self.ultimo {
            partes.push(format!("SITE BLOQUEADO na Conta {}: {site}", conta + 1));
        }
        if !sem_protecao.is_empty() {
            let contas: Vec<String> = sem_protecao.iter().map(|i| (i + 1).to_string()).collect();
            partes.push(format!("JOGO NÃO ABERTO por falta de proteção: Conta {}", contas.join(", ")));
        }
        partes.push(programa.into());
        partes.join(" | ")
    }

    /// Texto com tudo que ainda não teve mensagem, ou None.
    pub fn mensagem(&mut self) -> Option<String> {
        let (sites, contas) = (std::mem::take(&mut self.sites), std::mem::take(&mut self.sem_protecao));
        let mut blocos = Vec::new();
        if !contas.is_empty() {
            let linhas: Vec<String> = contas.iter().map(|i| format!("Conta {}: o jogo não foi aberto", i + 1)).collect();
            blocos.push(format!(
                "{}\n\nAs proteções do navegador embutido não ligaram, e sem elas o programa não abre o jogo.\n\n\
                 Feche o programa, atualize o Windows e abra de novo. Se continuar, mande uma foto desta mensagem.",
                linhas.join("\n")
            ));
        }
        for titulo in std::mem::take(&mut self.extensoes) {
            blocos.push(format!(
                "A extensão {titulo} não foi carregada: os arquivos dela mudaram ou não passaram na conferência.\n\n\
                 O jogo abre normalmente, sem ela, e ela ficou desligada em todas as contas. O motivo está em Ajustes, na página da \
                 extensão. Se não foi você quem mexeu na pasta do app, importe de novo pelo navegador."
            ));
        }
        if !sites.is_empty() {
            let mut linhas: Vec<String> = sites.iter().take(MAX_NA_MENSAGEM).map(|(i, s)| format!("Conta {}: {s}", i + 1)).collect();
            if sites.len() > MAX_NA_MENSAGEM {
                linhas.push(format!("e mais {}", sites.len() - MAX_NA_MENSAGEM));
            }
            blocos.push(format!(
                "O programa bloqueou um site que não está na lista dele:\n\n{}\n\n\
                 Se você estava entrando na conta e a página não andou, foi por isso. Não é erro seu.\n\n\
                 Anote só o nome acima e mande para quem te passou o programa. Os nomes também ficam em Ajustes > Registro de erros.",
                linhas.join("\n")
            ));
        }
        (!blocos.is_empty()).then(|| blocos.join("\n\n"))
    }
}
