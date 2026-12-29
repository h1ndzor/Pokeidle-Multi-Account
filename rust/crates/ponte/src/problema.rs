//! Relatório de problema (`src/problem-report.js`): um texto em português, sem dados pessoais, para quem testa pedir ajuda.
//! Só regra: tudo entra por parâmetro e o texto sai pronto para a área de transferência.
//!
//! **Lista de permissão.** Só saem números, datas e frases escritas neste arquivo. Nenhum texto que entra é copiado: ele só
//! escolhe uma frase daqui, ou vale "desconhecido". O app atual copia as linhas do registro e apaga delas o que reconhece;
//! isso deixa passar o que não reconhece (nome avulso, pasta de outro disco, endereço), e por isso aqui é diferente.
use crate::js::sim;
use registro::app_log::local_stamp;
use regras::pulse;
use serde_json::Value;

pub const MAX_EVENTOS: usize = 50; // Últimos eventos do registro que vão no relatório.
const DESCONHECIDO: &str = "desconhecido";
const TITULO: &str = "Relatório de problema do PokeIdle Multi";

const PULSOS: [(&str, &str); 6] = [
    ("off", "desativada"),
    ("ok", "caçando"),
    ("slow", "ritmo caindo"),
    ("problem", "problema"),
    ("busy", "ocupada"),
    ("waiting", "aguardando dados"),
];

const VISTAS: [(&str, &str); 3] = [("grid", "Grid"), ("colunas", "Colunas"), ("foco", "Foco")];

const SISTEMAS: [(&str, &str); 7] = [
    ("win32", "Windows"),
    ("darwin", "macOS"),
    ("linux", "Linux"),
    ("freebsd", "FreeBSD"),
    ("openbsd", "OpenBSD"),
    ("aix", "AIX"),
    ("sunos", "SunOS"),
];

const ARQUITETURAS: [&str; 9] = ["arm64", "arm", "ia32", "loong64", "mips64", "ppc64", "riscv64", "s390x", "x64"];

fn texto(v: &Value) -> String {
    v.as_str().map(str::trim).unwrap_or_default().to_string()
}

fn so_numeros(v: &str) -> bool {
    !v.is_empty() && v.len() <= 10 && v.bytes().all(|b| b.is_ascii_digit())
}

/// Números separados por ponto (`10.0.26100`).
fn e_numerica(v: &str, partes: std::ops::RangeInclusive<usize>) -> bool {
    partes.contains(&v.split('.').count()) && v.split('.').all(so_numeros)
}

/// `1.2.3`, com ou sem `-beta.4`. Outro sufixo é texto livre, e não entra.
fn e_versao(v: &str) -> bool {
    let (base, sufixo) = v.split_once('-').map_or((v, None), |(b, s)| (b, Some(s)));
    let conhecido = |s: &str| s.split_once('.').is_some_and(|(nome, n)| ["alpha", "beta", "rc"].contains(&nome) && so_numeros(n));
    e_numerica(base, 3..=4) && sufixo.is_none_or(conhecido)
}

fn versao(v: &Value) -> String {
    let v = texto(v);
    if e_versao(&v) { v } else { DESCONHECIDO.into() }
}

fn inteiro_positivo(v: &Value) -> Option<i64> {
    v.as_f64().filter(|n| n.fract() == 0.0 && *n > 0.0 && *n <= 9_007_199_254_740_991.0).map(|n| n as i64)
}

/// Em GB com uma casa decimal, no formato do Brasil: "15,9 GB".
fn memoria_gb(total: &Value) -> String {
    match total.as_f64() {
        Some(t) if t.is_finite() && t > 0.0 && t <= 2f64.powi(50) => {
            let decimos = (t / 2f64.powi(30) * 10.0).round() as i64;
            format!("{},{} GB", decimos / 10, decimos % 10)
        }
        _ => DESCONHECIDO.into(),
    }
}

fn linha_do_sistema(os: &Value) -> String {
    let plataforma = texto(&os["platform"]);
    let Some((_, nome)) = SISTEMAS.iter().find(|(k, _)| plataforma.as_str() == *k) else {
        return format!("Sistema operacional: {DESCONHECIDO}");
    };
    let versao = texto(&os["release"]);
    format!("Sistema operacional: {nome}{}", if e_numerica(&versao, 1..=4) { format!(" {versao}") } else { String::new() })
}

fn ambiente(app: &Value, os: &Value, memoria: &Value) -> Vec<String> {
    let arquitetura = texto(&os["arch"]);
    vec![
        format!("Versão do app: {}", versao(&app["version"])),
        format!("Electron: {}", versao(&app["electron"])),
        linha_do_sistema(os),
        format!("Arquitetura: {}", if ARQUITETURAS.contains(&arquitetura.as_str()) { arquitetura } else { DESCONHECIDO.into() }),
        format!("RAM total: {}", memoria_gb(&memoria["total"])),
    ]
}

/// "última leitura há 5 s", "há 2 min", "há 1 h 05 min". Idade sem número fica explícita.
fn leitura_ha(ms: &Value) -> String {
    let Some(secs) = ms.as_f64().filter(|t| t.is_finite()).map(|t| (t.max(0.0) / 1000.0).floor()) else {
        return "nenhuma leitura até agora".into();
    };
    let (minutos, segundos) = ((secs / 60.0).floor(), secs % 60.0);
    if minutos == 0.0 {
        return format!("última leitura há {segundos} s");
    }
    if minutos < 60.0 {
        return format!("última leitura há {minutos} min");
    }
    format!("última leitura há {} h{} min", (minutos / 60.0).floor(), format!("{:0>2}", minutos % 60.0))
}

/// Pulso como na barra: conta desligada; problema da página ou do jogo vence o resto; depois o pulso do jogo.
fn pulso_chave(conta: &Value) -> &'static str {
    if !sim(&conta["on"]) {
        return "off";
    }
    if sim(&conta["pageProblem"]) || conta["game"]["problem"].as_str().is_some_and(|t| !t.trim().is_empty()) {
        return "problem";
    }
    let jogo = conta.get("game").filter(|j| !j.is_null());
    pulse::pulse_of(jogo)
}

/// Com métricas quando o app mediu ao menos uma das duas taxas (XP/h ou Gold/h); zero conta como medido.
fn tem_taxas(taxas: &Value) -> bool {
    taxas.as_array().is_some_and(|l| l.iter().take(2).any(|t| t.as_f64().is_some_and(|n| n.is_finite() && n >= 0.0)))
}

fn rotulo_de<'a>(tabela: &[(&'a str, &'a str)], chave: &str) -> &'a str {
    tabela.iter().find(|(k, _)| *k == chave).map(|(_, v)| *v).unwrap_or("aguardando dados")
}

fn linha_da_conta(conta: &Value) -> String {
    let pulso = pulso_chave(conta);
    let cabeca = format!("Conta {}: ", inteiro_positivo(&conta["number"]).unwrap_or(1));
    if pulso == "off" {
        return cabeca + "desativada";
    }
    let vista = if sim(&conta["visible"]) {
        "visível"
    } else if conta.get("visible") == Some(&Value::Bool(false)) {
        "oculta"
    } else {
        "visibilidade desconhecida"
    };
    format!("{}pulso {}; {}; {} métricas; {}", cabeca, rotulo_de(&PULSOS, pulso), leitura_ha(&conta["readMs"]), if tem_taxas(&conta["rates"]) { "com" } else { "sem" }, vista)
}

/// A contagem e uma linha por conta do modo. Conta fora do modo (a quarta no modo de 3) não aparece.
fn secao_das_contas(quantas: &Value, linhas: &Value) -> (String, Vec<String>) {
    let contas: Vec<Value> = linhas.as_array().cloned().unwrap_or_default();
    let no_modo: Vec<&Value> = contas.iter().filter(|c| c.get("inMode") != Some(&Value::Bool(false))).collect();
    let ligadas = no_modo.iter().filter(|c| sim(&c["on"])).count();
    let total = inteiro_positivo(quantas).unwrap_or(no_modo.len() as i64);
    let resumo = format!("Contas configuradas: {total} ({ligadas}{})", if ligadas == 1 { " ligada" } else { " ligadas" });
    (resumo, no_modo.iter().map(|c| linha_da_conta(c)).collect())
}

fn linha_do_desempenho(opcoes: &Value) -> String {
    let estado = |v: &Value, ligado: &str, desligado: &str, sabe: &str| {
        if sim(v) { ligado.to_string() } else if v == &Value::Bool(false) { desligado.to_string() } else { sabe.to_string() }
    };
    let vista = texto(&opcoes["view"]);
    format!("Desempenho: modo leve {}; economia {}; vista {}",
        estado(&opcoes["light"], "ligado", "desligado", DESCONHECIDO),
        estado(&opcoes["economy"], "ligada", "desligada", DESCONHECIDO),
        VISTAS.iter().find(|(k, _)| vista.as_str() == *k).map(|(_, v)| *v).unwrap_or(DESCONHECIDO))
}

fn linha_da_janela(limites: &Value) -> String {
    let (largura, altura) = (inteiro_positivo(&limites["width"]), inteiro_positivo(&limites["height"]));
    let medida = match (largura, altura) {
        (Some(l), Some(a)) => format!("{l} × {a}"),
        _ => DESCONHECIDO.into(),
    };
    format!("Janela: {medida}{}", if sim(&limites["maximized"]) { " (maximizada)" } else { "" })
}

// ---- eventos do registro ----

const NIVEIS: [&str; 3] = ["info", "aviso", "erro"];

/// As partes do app que escrevem no registro.
const ORIGENS: [&str; 16] = ["app", "avisos", "bandeja", "conta", "desempenho", "energia", "extensoes", "historico", "janela", "memoria", "preferencias", "processo", "resumo", "sites", "vigia", "windows"];

/// (origem, começo do evento depois do número da conta, frase que sai). O começo só escolhe a frase: o resto da linha, onde
/// ficam motivos, nomes e caminhos, nunca é copiado.
const FRASES: [(&str, &str, &str); 52] = [
    ("app", "Início do PokeIdle Multi", "o app abriu"),
    ("app", "Fim", "o app fechou"),
    ("avisos", "O link ou token", "o link dos avisos no celular não pôde ser cifrado ou aberto"),
    ("avisos", "Um aviso no celular não foi entregue", "um aviso no celular não foi entregue"),
    ("avisos", "O Windows não mostrou a notificação", "o Windows não mostrou uma notificação"),
    ("bandeja", "Não foi possível criar o ícone da bandeja", "o Windows não criou o ícone da bandeja; a opção de esconder na bandeja voltou a ficar desligada"),
    ("bandeja", "Não foi possível tirar o ícone da bandeja", "o ícone da bandeja não pôde ser tirado"),
    ("conta", "as proteções não ligaram", "as proteções não ligaram e o jogo não foi aberto"),
    ("conta", "não foi possível recarregar", "a conta não pôde ser recarregada"),
    ("conta", "se a página pedir para fechar", "a proteção contra fechar a página não ligou"),
    ("conta", "voltou", "voltou a funcionar"),
    ("conta", "Servidor respondeu HTTP", "o servidor do jogo respondeu com erro"),
    ("conta", "A página não abriu", "a página não abriu"),
    ("conta", "Página interrompida", "a página parou"),
    ("conta", "Página sem responder", "a página ficou sem responder"),
    ("conta", "Rede indisponível", "o Windows ficou sem rede"),
    ("desempenho", "Modo econômico", "o modo econômico mudou; vale ao reabrir o programa"),
    ("energia", "Não foi possível impedir a suspensão do Windows", "o Windows recusou impedir a suspensão; a opção voltou a ficar desligada"),
    ("energia", "Não foi possível soltar o impedimento de suspensão", "o Windows recusou soltar o impedimento de suspensão; o app continua tentando"),
    ("energia", "O Windows soltou o impedimento de suspensão", "o Windows soltou o impedimento de suspensão"),
    ("extensoes", "A conferência recusou", "uma extensão não passou na conferência e não foi carregada"),
    ("extensoes", "as extensões não foram conferidas", "o navegador embutido não disse quais extensões estão ligadas"),
    ("extensoes", "uma extensão não carregou", "uma extensão não carregou"),
    ("extensoes", "Extensão importada", "uma extensão foi importada"),
    ("extensoes", "Extensão removida", "uma extensão foi removida"),
    ("extensoes", "A extensão não foi importada", "uma extensão não foi importada"),
    ("extensoes", "A extensão não foi removida", "uma extensão não foi removida por inteiro"),
    ("extensoes", "A conferência não foi guardada", "a conferência de uma extensão não foi guardada por inteiro"),
    ("extensoes", "A cópia antiga do Rotom Sniper saiu", "a cópia antiga do Rotom Sniper saiu da pasta do app"),
    ("historico", "O CSV não foi gravado", "o CSV não foi gravado"),
    ("janela", "O relatório flutuante não abriu", "o relatório flutuante não abriu"),
    ("janela", "O relatório de problema não foi copiado", "o relatório de problema não foi copiado"),
    ("janela", "O relatório de memória não foi copiado", "o relatório de memória não foi copiado"),
    ("janela", "Não foi possível mudar", "o Windows recusou uma mudança"),
    ("janela", "As proteções da tela", "as proteções de uma tela não ligaram"),
    ("janela", "Não foi possível esconder a janela na bandeja", "a janela não se escondeu na bandeja; ela continua à vista"),
    ("janela", "Não foi possível mostrar ou esconder uma conta", "o Windows recusou mostrar ou esconder uma conta"),
    ("memoria", "Não foi possível medir", "não foi possível medir CPU e memória"),
    ("preferencias", "Não foi possível salvar", "as preferências não foram salvas"),
    ("preferencias", "O preferences.json não pôde ser lido", "as preferências não puderam ser lidas"),
    ("preferencias", "As preferências não puderam ser lidas", "as preferências não puderam ser lidas"),
    ("preferencias", "Não foi possível recriar", "as preferências não foram recriadas"),
    ("preferencias", "Preferências recriadas", "as preferências foram recriadas"),
    ("processo", "quadro dentro do jogo encerrado", "um quadro dentro do jogo foi encerrado"),
    ("processo", "Processo auxiliar encerrado", "um processo auxiliar foi encerrado"),
    ("resumo", "O resumo no celular não saiu", "o resumo no celular não foi entregue"),
    ("resumo", "", "falha no resumo, no histórico ou nos raros"),
    ("sites", "site bloqueado", "site bloqueado"),
    ("vigia", "a leitura do jogo não ligou", "a leitura do jogo não ligou"),
    ("vigia", "", "mudou o que a leitura do jogo encontra"),
    ("windows", "Falha ao sincronizar início com o Windows", "o início com o Windows não pôde ser conferido no registro do Windows"),
    ("windows", "Falha ao restaurar início com o Windows", "o início com o Windows não pôde ser devolvido ao valor anterior no registro do Windows"),
];

/// `2026-12-26T10:00:00.000-03:00`, exatamente como o registro escreve.
fn e_carimbo(v: &str) -> bool {
    const MOLDE: &[u8] = b"0000-00-00T00:00:00.000+00:00";
    v.len() == MOLDE.len()
        && v.bytes().zip(MOLDE).all(|(b, m)| match m {
            b'0' => b.is_ascii_digit(),
            b'+' => b == b'+' || b == b'-',
            _ => b == *m,
        })
}

/// "Conta 02: x" → (2, "x"). Só as contas que existem.
fn separar_conta(evento: &str) -> (Option<usize>, &str) {
    for n in 1..=crate::nucleo::CONTAS {
        if let Some(resto) = evento.strip_prefix(&format!("Conta {n:02}")).filter(|r| r.starts_with([':', ' '])) {
            return (Some(n), resto.trim_start_matches([':', ' ']));
        }
    }
    (None, evento)
}

/// `CARIMBO [nível] [origem] evento` → a linha do relatório. Uma linha fora deste formato não foi escrita pelo registro e
/// fica de fora; as do bloqueio por senha também, como no app atual.
fn evento(linha: &str) -> Option<String> {
    let (carimbo, resto) = linha.split_once(" [")?;
    let (nivel, resto) = resto.split_once("] [")?;
    let (origem, texto) = resto.split_once("] ")?;
    let nivel = NIVEIS.iter().find(|n| **n == nivel)?;
    if !e_carimbo(carimbo) || origem.eq_ignore_ascii_case("bloqueio") {
        return None;
    }
    let (conta, texto) = separar_conta(texto);
    let conta = conta.map(|n| format!("conta {n}: ")).unwrap_or_default();
    let frase = FRASES.iter().find(|(o, comeco, _)| *o == origem && texto.starts_with(comeco)).map_or("detalhe omitido", |f| f.2);
    let origem = ORIGENS.iter().find(|o| **o == origem).unwrap_or(&"outra parte");
    Some(format!("{carimbo} [{nivel}] {origem}: {conta}{frase}"))
}

fn eventos(registro: &Value) -> Vec<String> {
    let mut linhas: Vec<String> = registro.as_array().into_iter().flatten().filter_map(Value::as_str).filter_map(evento).collect();
    linhas.drain(..linhas.len().saturating_sub(MAX_EVENTOS));
    linhas
}

/// Monta o relatório. `dados`: app { version, electron }, os { platform, release, arch }, memory { total } em bytes,
/// accountCount, accounts [{ number, inMode, on, pageProblem, game { problem, slow, place }, readMs, rates, visible }],
/// performance { light, economy, view }, window { width, height, maximized }, log (linhas do registro, a mais antiga
/// primeiro); `agora` em ms e `fuso` em minutos a leste de UTC. Devolve o texto pronto para a área de transferência.
pub fn texto_de(dados: &Value, agora: f64, fuso: i32) -> String {
    let (resumo, linhas) = secao_das_contas(&dados["accountCount"], &dados["accounts"]);
    let eventos = eventos(&dados["log"]);
    let titulo_dos_eventos = if eventos.is_empty() {
        "Últimos eventos do Registro de erros: nenhum evento registrado ainda.".to_string()
    } else {
        format!("Últimos eventos do Registro de erros ({})", eventos.len())
    };
    let mut fora = vec![TITULO.to_string(), format!("Gerado em: {}", local_stamp(agora, fuso)), String::new()];
    fora.extend(ambiente(&dados["app"], &dados["os"], &dados["memory"]));
    fora.push(resumo);
    fora.push(linha_do_desempenho(&dados["performance"]));
    fora.push(linha_da_janela(&dados["window"]));
    fora.push(String::new());
    fora.push("Estado das contas".to_string());
    fora.extend(linhas);
    fora.push(String::new());
    fora.push(titulo_dos_eventos);
    fora.extend(eventos);
    fora.push(String::new());
    fora.push("Fim do relatório.".to_string());
    fora.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// Campos que hoje vêm do programa, com texto livre no lugar: nenhum passa.
    #[test]
    fn campo_com_texto_livre_vale_desconhecido() {
        let livre = "Ana-Lima";
        let dados = json!({
            "app": { "version": "1.0.0-AnaLima", "electron": "1.0.0+Ana.Lima" }, "os": { "platform": "win32", "release": livre, "arch": livre },
            "memory": { "total": livre }, "accountCount": livre, "performance": { "light": livre, "economy": livre, "view": livre },
            "accounts": [{ "number": livre, "on": true, "game": { "problem": livre, "place": livre }, "readMs": livre, "rates": [livre], "visible": livre, "name": livre }],
            "window": { "width": livre, "height": livre, "maximized": livre }, "log": [livre, null, 3], "diagnostics": [livre], "private": [livre], "home": livre,
        });
        let t = texto_de(&dados, 0.0, 0);
        assert!(!t.contains("Ana") && !t.contains("Lima"), "{t}");
    }

    #[test]
    fn versoes_aceitas() {
        assert!(["0.1.0", "1.4.0-beta.1", "10.0.26100.1"].iter().all(|v| e_versao(v)));
        assert!(!["1.0", "1.0.0-", "1.0.0-beta", "1.0.0-beta.x", "1.0.0-ana.1", "1.0.0+1", "１.0.0", ""].iter().any(|v| e_versao(v)));
    }
}
