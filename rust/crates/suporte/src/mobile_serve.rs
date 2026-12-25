//! Porta de `src/mobile-serve.js`: diagnóstico só de leitura do Tailscale Serve. Nada aqui publica
//! rota: o comando sugerido é um texto para a pessoa rodar, e só sai com prova de rota livre.
//!
//! Processo entra por [`Consulta`]; o relógio e a plataforma, por parâmetro.
use crate::mobile_policy::valid_origin;
use remoto::jsjson::{self, Js};
use serde_json::{json, Value};

pub const EXECUTAVEL: &str = "C:\\Program Files\\Tailscale\\tailscale.exe";
/// `maxBuffer`: saída maior que isto é falha.
pub const SAIDA_MAXIMA: usize = 1024 * 1024;
/// `timeout` de cada consulta.
pub const PRAZO_MS: u64 = 5000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FalhaConsulta {
    /// `ENOENT`: o executável não está na pasta padrão.
    NaoEncontrado,
    /// Prazo, saída demais, código de saída diferente de zero ou qualquer outro erro.
    Outra,
}

/// Quem roda o programa: caminho absoluto, argumentos separados, sem shell, sem janela, com
/// [`PRAZO_MS`] e [`SAIDA_MAXIMA`]. Devolve só a saída padrão; a de erro nunca chega aqui.
pub trait Consulta {
    fn rodar(&mut self, executavel: &str, argumentos: &[&str]) -> Result<Vec<u8>, FalhaConsulta>;
}

/// O diagnóstico (`null` do JS é `None`: "não deu para saber", diferente de `false`).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Diagnostico {
    pub checked_at: f64,
    pub installed: Option<bool>,
    pub connected: Option<bool>,
    pub magic_dns: Option<bool>,
    pub https: Option<bool>,
    pub suggested_origin: Option<String>,
    pub funnel: Option<bool>,
    pub conflict443: Option<bool>,
    pub command: Option<String>,
    pub instructions: Vec<String>,
}

impl Diagnostico {
    /// O objeto que o JS devolve à tela.
    pub fn json(&self) -> Value {
        json!({
            "checkedAt": remoto::js::out(self.checked_at), "installed": self.installed, "connected": self.connected,
            "magicDNS": self.magic_dns, "https": self.https, "suggestedOrigin": self.suggested_origin,
            "funnel": self.funnel, "conflict443": self.conflict443, "command": self.command,
            "instructions": self.instructions,
        })
    }
}

type Campos = [(Vec<u16>, Js)];

fn objeto(v: Option<&Js>) -> Option<&Campos> {
    match v {
        Some(Js::Obj(campos)) => Some(campos),
        _ => None,
    }
}

fn ler(consulta: &mut dyn Consulta, argumentos: &[&str]) -> Result<Js, FalhaConsulta> {
    let saida = consulta.rodar(EXECUTAVEL, argumentos)?;
    if saida.len() > SAIDA_MAXIMA {
        return Err(FalhaConsulta::Outra);
    }
    let dados = jsjson::parse(&String::from_utf8_lossy(&saida)).ok_or(FalhaConsulta::Outra)?;
    if objeto(Some(&dados)).is_none() {
        return Err(FalhaConsulta::Outra);
    }
    Ok(dados)
}

#[derive(Default)]
struct Rotas {
    funnel: bool,
    conflito: bool,
    desconhecido: bool,
}

/// `/^[1-9]\d{0,4}$/` e até 65535.
fn porta_valida(p: &str) -> bool {
    (1..=5).contains(&p.len()) && !p.starts_with('0') && p.bytes().all(|b| b.is_ascii_digit()) && p.parse::<u32>().is_ok_and(|n| n <= 65535)
}

impl Rotas {
    /// Não supor que uma rota é nossa, nem mesmo se a porta local coincidir.
    fn inspecionar(&mut self, config: Option<&Js>, dentro: bool) {
        let Some(campos) = objeto(config) else {
            self.desconhecido = true;
            return;
        };
        for (chave, mapa) in campos {
            let Some(mapa) = objeto(Some(mapa)) else {
                self.desconhecido = true;
                continue;
            };
            let chave = String::from_utf16_lossy(chave);
            match chave.as_str() {
                "AllowFunnel" => {
                    for (_, valor) in mapa {
                        match valor {
                            Js::Bool(true) => self.funnel = true,
                            Js::Bool(false) => {}
                            _ => self.desconhecido = true,
                        }
                    }
                }
                "TCP" | "Web" => {
                    for (endereco, rota) in mapa {
                        let endereco = String::from_utf16_lossy(endereco);
                        let corte = endereco.rfind(':');
                        let porta = if chave == "TCP" { endereco.as_str() } else { &endereco[corte.map_or(0, |i| i + 1)..] };
                        if porta == "443" {
                            self.conflito = true;
                        }
                        if objeto(Some(rota)).is_none() || !porta_valida(porta) || (chave == "Web" && corte.unwrap_or(0) == 0) {
                            self.desconhecido = true;
                        }
                    }
                }
                "Foreground" | "Services" if !dentro => {
                    for (_, filho) in mapa {
                        self.inspecionar(Some(filho), true);
                    }
                }
                _ => self.desconhecido = true,
            }
        }
    }

    fn resposta(&self, achou: bool) -> Option<bool> {
        if achou {
            Some(true)
        } else if self.desconhecido {
            None
        } else {
            Some(false)
        }
    }
}

fn dns_name(valor: Option<&Js>) -> Option<String> {
    let nome = valor?.as_str()?;
    if nome.is_empty() || !nome.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-') {
        return None;
    }
    let nome = nome.to_ascii_lowercase();
    let nome = nome.strip_suffix('.').unwrap_or(&nome);
    valid_origin(&format!("https://{nome}")).then(|| nome.to_string())
}

fn ler_estado(d: &mut Diagnostico, estado: &Js) {
    d.installed = Some(true);
    let Some(Js::Str(backend)) = estado.get("BackendState") else { return };
    let (rede, no) = (estado.get("CurrentTailnet"), estado.get("Self"));
    let conectado = String::from_utf16_lossy(backend) == "Running"
        && objeto(rede).is_some()
        && objeto(no).is_some()
        && matches!(no.and_then(|n| n.get("Online")), Some(Js::Bool(true)))
        && matches!(no.and_then(|n| n.get("Expired")), None | Some(Js::Bool(false)));
    d.connected = Some(conectado);
    if !conectado {
        return;
    }
    if let Some(Js::Bool(magic)) = rede.and_then(|r| r.get("MagicDNSEnabled")) {
        d.magic_dns = Some(*magic);
    }
    let Some(nome) = dns_name(no.and_then(|n| n.get("DNSName"))) else { return };
    match estado.get("CertDomains") {
        Some(Js::Null) => d.https = Some(false),
        Some(Js::Arr(certs)) if certs.iter().all(|c| matches!(c, Js::Str(_))) => {
            d.https = Some(certs.iter().any(|c| dns_name(Some(c)).as_deref() == Some(&nome)));
        }
        _ => {}
    }
    d.suggested_origin = Some(format!("https://{nome}"));
}

fn orientar(d: &mut Diagnostico, origem: &str, porta: Option<u16>) {
    let mut passo = |t: &str| d.instructions.push(t.to_string());
    if d.funnel == Some(true) {
        passo("Funnel detectado: pode haver acesso público. Não prossiga. Peça ao administrador para revisar a publicação.");
    }
    if d.conflict443 == Some(true) {
        passo("A porta 443 já tem uma rota. Não inicie outra nem substitua a existente.");
    }
    if d.funnel.is_none() || d.conflict443.is_none() {
        passo("Não foi possível conferir as rotas do Serve. Não prossiga sem verificar a configuração.");
    }
    if d.connected != Some(true) {
        passo("Conecte o PC e o celular à mesma rede Tailscale e verifique de novo.");
    } else {
        if d.suggested_origin.is_none() {
            passo("Confira o nome completo do PC no Tailscale e verifique de novo.");
        }
        if d.magic_dns != Some(true) {
            passo("Confira se o MagicDNS está ligado em DNS para o celular encontrar o PC pelo nome.");
        }
        if d.https != Some(true) {
            passo("Use um nome neutro antes de ativar HTTPS em DNS: o nome do certificado fica em registros públicos. Verifique de novo.");
        }
    }
    if !d.instructions.is_empty() {
        return;
    }
    let mut passo = |t: String| d.instructions.push(t);
    passo("Confira o nome do PC (o certificado aparece em registros públicos) e limite o acesso TCP 443 a este celular nas regras do Tailscale.".into());
    if d.suggested_origin.as_deref() != Some(origem) {
        if porta.is_some() {
            passo("Antes de trocar a origem, encerre o Serve anterior com Ctrl+C. A troca desliga o acesso local.".into());
        }
        passo("Confira e confirme a origem sugerida no aplicativo. Isso salva o endereço, mas não publica o painel. Verifique de novo.".into());
        return;
    }
    let Some(porta) = porta.filter(|p| *p > 0) else {
        passo("Ligue o acesso local para abrir uma porta no PC e verifique de novo.".into());
        return;
    };
    let alvo = format!("http://127.0.0.1:{porta}");
    passo("No PowerShell, execute o comando abaixo. Ele encaminha HTTPS da rede Tailscale para o painel local enquanto o terminal ficar aberto.".into());
    passo(format!("Confira “Available within your tailnet”, {origem} e o destino {alvo}. Se algo diferir, pressione Ctrl+C e não abra o painel. Se estiver correto, abra o endereço HTTPS no celular com Tailscale ligado."));
    passo("Mantenha o terminal aberto. Antes de desligar, bloquear ou sair, pressione Ctrl+C e confira se a rota sumiu em tailscale serve status.".into());
    d.command = Some(format!("& \"{EXECUTAVEL}\" serve --https=443 {alvo}"));
}

/// `checkServe({ origin, port }, { run, platform, now })`. `origem` e `porta` são estado local do
/// controlador, nunca conteúdo vindo da tela. Bloqueia enquanto as consultas rodam.
pub fn check_serve(origem: &str, porta: Option<u16>, consulta: &mut dyn Consulta, windows: bool, agora: f64) -> Diagnostico {
    let mut d = Diagnostico { checked_at: agora, ..Default::default() };
    if !windows {
        d.instructions.push("A verificação automática está disponível apenas no Windows.".into());
        return d;
    }
    match ler(consulta, &["status", "--json"]) {
        Ok(estado) => ler_estado(&mut d, &estado),
        Err(falha) => {
            d.instructions.push(if falha == FalhaConsulta::NaoEncontrado {
                d.installed = Some(false);
                "Tailscale não encontrado na pasta padrão. Instale o aplicativo oficial no PC e no celular e entre na mesma rede.".into()
            } else {
                "Não foi possível ler o estado do Tailscale. Confira o aplicativo e tente de novo.".into()
            });
            return d;
        }
    }
    // Sem prova de rota livre, não oferecer comando.
    if let Ok(config) = ler(consulta, &["serve", "status", "--json"]) {
        let mut r = Rotas::default();
        r.inspecionar(Some(&config), false);
        d.funnel = r.resposta(r.funnel);
        d.conflict443 = r.resposta(r.conflito);
    }
    orientar(&mut d, origem, porta);
    d
}
