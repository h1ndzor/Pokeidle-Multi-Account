//! Estado das lives no app que não é portado do JavaScript: favoritos manuais, ordem preferida,
//! alvo de janelas abertas, limite de troca, lives fechadas à mão e notificações com ação.
use lives::lives_troca::Seguindo;
use regras::lives_policy;
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::Path;

/// Guarda só as escolhas que valem entre execuções: o modo de troca e os favoritos (nomes de canais).
pub const ARQUIVO: &str = "lives-app.json";

/// Como agir quando uma live cai ou uma seguida entra no lugar de uma não seguida.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ModoTroca {
    /// Trocar sozinha e avisar (padrão).
    Auto,
    /// Só avisar; a notificação traz o botão "Trocar".
    Avisar,
}

impl ModoTroca {
    pub fn nome(self) -> &'static str {
        match self {
            ModoTroca::Auto => "auto",
            ModoTroca::Avisar => "notify",
        }
    }

    pub fn de_nome(valor: &str) -> Option<ModoTroca> {
        match valor {
            "auto" => Some(ModoTroca::Auto),
            "notify" => Some(ModoTroca::Avisar),
            _ => None,
        }
    }
}

/// A proposta do modo "só avisar" (e o aviso "sem candidata" dos dois modos) numa plataforma.
///
/// Regra de estados, por plataforma:
/// - **Leitura válida**: só decide quem tem lista de oficiais válida da plataforma em alguma conta
///   aberta. Sem ela nada muda: não abre, não avisa, não solta dispensada, não conta queda.
/// - **Vaga**: alvo (o que a pessoa abriu) menos as abertas. Em "auto" a melhor candidata abre; em
///   "só avisar" há uma proposta.
/// - **Dispensada**: fechada à mão. Fora de toda escolha automática; sai só por ação da pessoa
///   (abrir, recarregar) ou quando uma leitura válida mostra a live fora do ar (aí é candidata comum
///   quando voltar).
/// - **Avisada**: cada candidata é avisada no máximo uma vez por vaga (e o "sem candidata" também).
///   Enquanto a proposta vigente continuar válida ela fica, mesmo que a ordem mude; se deixar de valer,
///   passa para a próxima. Preencher a vaga ou uma ação da pessoa encerra a proposta. O botão do aviso
///   carrega o número da proposta e só age sobre a vigente.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Proposta {
    /// Chave do canal que cederia o lugar (só na troca de não seguida por seguida; sem vaga).
    pub saindo: Option<String>,
    /// Chave da candidata vigente; `None` depois do aviso "nenhuma outra live disponível".
    pub entrando: Option<String>,
    /// O que já foi avisado nesta vaga: chave da candidata (vazia = "sem candidata") → número do botão.
    pub avisadas: BTreeMap<String, u64>,
}

impl Proposta {
    /// Número do botão da proposta vigente.
    pub fn numero(&self) -> Option<u64> {
        self.entrando.as_ref().and_then(|c| self.avisadas.get(c)).copied()
    }
}

#[derive(Clone, Debug)]
pub struct AjustesLives {
    pub troca: ModoTroca,
    /// Favoritos marcados à mão na tela: valem como "seguida", sempre.
    pub favoritos: BTreeSet<String>,
    /// O que a página confirmou (quando houver sinal seguro); ausente é `Desconhecido`, nunca "não segue".
    pub seguindo: BTreeMap<String, Seguindo>,
    /// Canais que a pessoa fechou à mão: ficam fora das escolhas automáticas até ela abrir de novo ou
    /// a live encerrar e voltar.
    pub dispensadas: BTreeSet<String>,
    /// Maior saldo de pontos já lido por canal (os pontos são por canal).
    pub pontos: BTreeMap<String, i64>,
    /// Quantas lives a pessoa quer abertas por plataforma (as que ela abriu; não cresce sozinho).
    pub alvo: BTreeMap<String, usize>,
    /// Última troca de uma não seguida por uma seguida, por plataforma.
    pub ultima_troca: BTreeMap<String, f64>,
    /// Canal que caiu ou falhou, e quando: fica fora da escolha automática por 10 min.
    pub recentes: BTreeMap<String, f64>,
    /// Nome do último canal que caiu/encerrou, por plataforma, para o texto do aviso.
    pub ultima_queda: BTreeMap<String, String>,
    /// A proposta da vaga aberta, por plataforma (ver [`Proposta`]).
    pub proposta: BTreeMap<String, Proposta>,
    /// Número do último botão de notificação emitido.
    pub propostas: u64,
    /// Pedido da leitura do botão Seguir → chave do canal da janela.
    pub seguidas: HashMap<u64, String>,
    /// Último pedido de leitura aplicado por chave (resposta velha não sobrescreve a nova).
    pub seguindo_visto: BTreeMap<String, u64>,
    /// Número do próximo pedido de leitura do botão Seguir.
    pub serie: u64,
}

impl Default for AjustesLives {
    fn default() -> Self {
        AjustesLives {
            troca: ModoTroca::Auto,
            favoritos: BTreeSet::new(),
            seguindo: BTreeMap::new(),
            dispensadas: BTreeSet::new(),
            pontos: BTreeMap::new(),
            alvo: BTreeMap::new(),
            ultima_troca: BTreeMap::new(),
            recentes: BTreeMap::new(),
            ultima_queda: BTreeMap::new(),
            proposta: BTreeMap::new(),
            propostas: 0,
            seguidas: HashMap::new(),
            seguindo_visto: BTreeMap::new(),
            serie: 0,
        }
    }
}

impl AjustesLives {
    pub fn seguido(&self, chave: &str) -> bool {
        lives::lives_troca::seguido(chave, &self.favoritos, &self.seguindo)
    }

    pub fn pontos_de(&self, chave: &str) -> Option<i64> {
        self.pontos.get(chave).copied()
    }

    pub fn novo_pedido(&mut self) -> u64 {
        self.serie += 1;
        self.serie
    }

    /// Fechou tudo (desligar, sair ou travar): some o que só valia para as janelas abertas. Favoritos
    /// e o modo de troca são escolhas da pessoa e ficam.
    pub fn parar(&mut self) {
        self.alvo.clear();
        self.recentes.clear();
        self.ultima_queda.clear();
        self.proposta.clear();
        self.ultima_troca.clear();
        self.seguidas.clear();
        self.dispensadas.clear();
    }

    /// Saiu das plataformas: a leitura da página não vale mais; o que é manual fica.
    pub fn sair_das_plataformas(&mut self) {
        self.parar();
        self.seguindo.clear();
        self.seguindo_visto.clear();
    }
}

/// O texto de `lives-app.json`: só o modo de troca e os nomes dos canais favoritos.
pub fn texto_guardado(ajustes: &AjustesLives) -> String {
    json!({
        "swap": ajustes.troca.nome(),
        "favorites": ajustes.favoritos.iter().cloned().collect::<Vec<_>>(),
    })
    .to_string()
}

/// Lê `lives-app.json` da pasta do app. Ausente é o padrão, sem aviso; arquivo ilegível ou com formato
/// errado não derruba nada: volta ao padrão e devolve um aviso curto para o registro.
pub fn carregar(pasta: &Path) -> (AjustesLives, Option<String>) {
    let mut ajustes = AjustesLives::default();
    let caminho = pasta.join(ARQUIVO);
    let dados = match std::fs::read(&caminho) {
        Ok(d) => d,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return (ajustes, None),
        Err(e) => {
            let aviso = format!("Não foi possível ler {ARQUIVO} ({e}); favoritos e modo de troca voltam ao padrão.");
            return (ajustes, Some(aviso));
        }
    };
    if dados.len() > 64 * 1024 {
        return (ajustes, Some(format!("{ARQUIVO} é grande demais; favoritos e modo de troca voltam ao padrão.")));
    }
    let valor: Value = match serde_json::from_slice(&dados) {
        Ok(v) => v,
        Err(_) => return (ajustes, Some(format!("{ARQUIVO} não é um JSON válido; favoritos e modo de troca voltam ao padrão."))),
    };
    let Some(objeto) = valor.as_object() else {
        return (ajustes, Some(format!("{ARQUIVO} não tem o formato esperado; favoritos e modo de troca voltam ao padrão.")));
    };
    if let Some(modo) = objeto.get("swap").and_then(Value::as_str).and_then(ModoTroca::de_nome) {
        ajustes.troca = modo;
    }
    if let Some(lista) = objeto.get("favorites").and_then(Value::as_array) {
        for item in lista.iter().take(200) {
            let Some(texto) = item.as_str() else { continue };
            let Some((plataforma, nome)) = texto.split_once(':') else { continue };
            if !matches!(plataforma, "twitch" | "kick") {
                continue;
            }
            let canal = lives_policy::channel(plataforma, &Value::String(nome.to_string()));
            if !canal.is_empty() {
                ajustes.favoritos.insert(format!("{plataforma}:{canal}"));
            }
        }
    }
    (ajustes, None)
}
