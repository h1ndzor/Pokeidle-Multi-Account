//! Copia as telas atuais de src/ para telas/, que o Tauri embute no programa, e declara o único comando.
//! SEM A SENHA: `src/` é compartilhado com o app atual (que tem trava por senha); a cópia de cá tira o que
//! promete senha, porque esta versão não tem. Trecho mudado em `src/` = build quebrado com aviso do que conferir.
use std::collections::BTreeSet;
use std::fs;
use std::path::Path;

/// As telas desta etapa. Mesma lista de crates/ponte/src/telas.rs; um teste da ponte confere. O unlock.html
/// (tela da senha) não entra: a tela e o comando dela foram embora com a senha.
const PAGINAS: [&str; 7] = ["rail.html", "status.html", "index.html", "toggle.html", "grid-shortcut.html", "cards.html", "report.html"];

/// Os arquivos que a página pede em src="…" e href="…". Só nomes simples: nada fora da pasta.
fn pedidos(html: &str) -> impl Iterator<Item = &str> {
  ["src=\"", "href=\""].into_iter().flat_map(move |marca| html.split(marca).skip(1)).filter_map(|resto| resto.split('"').next())
}

/// Tira da cópia o que promete senha: no index.html, a aba e o painel do bloqueio — que levam junto o cartão do
/// modo estrito de sites, que em Rust é fixo e não tem opção —, o estilo e a linha da aba; no renderer.js, as linhas
/// que ligam a senha e o modo estrito, incluindo o bloco morto que sobraria (as funções sem quem as chame).
fn sem_senha(nome: &str, texto: &str) -> String {
  let tirar = |t: &str, pedaco: &str| match t.find(pedaco) {
    Some(i) => format!("{}{}", &t[..i], &t[i + pedaco.len()..]),
    None => panic!("{nome}: o trecho da senha mudou em src/; conferir a cópia para telas/ ({})", pedaco.chars().take(60).collect::<String>()),
  };
  let trocar = |t: &str, de: &str, para: &str| match t.find(de) {
    Some(i) => format!("{}{}{}", &t[..i], para, &t[i + de.len()..]),
    None => panic!("{nome}: o trecho da senha mudou em src/; conferir a cópia para telas/ ({})", de.chars().take(60).collect::<String>()),
  };
  let t = match nome {
    "index.html" => {
      let comeco = "<section id=\"password-panel\"";
      let fim = "            </section>";
      let Some(i) = texto.find(comeco) else { panic!("index.html: o painel da senha mudou em src/") };
      let Some(j) = texto[i..].find(fim) else { panic!("index.html: o fim do painel da senha mudou em src/") };
      let t = format!("{}{}", &texto[..i], &texto[i + j + fim.len()..]);
      let t = tirar(&t, r#"  <link rel="stylesheet" href="password.css">"#);
      let t = trocar(&t, "Precisa de senha no app, Tailscale e esta versão beta instalada. ", "");
      // "Ocultar jogos" só governa o MINIMIZAR; escondida na bandeja o desenho já pausa sempre (LEIA-ME §8).
      let t = trocar(&t, "Ocultar jogos ao minimizar ou esconder a janela (experimental)", "Ocultar jogos ao minimizar a janela (experimental)");
      let t = trocar(&t, "Pode reduzir o uso de recursos enquanto a janela estiver minimizada ou na bandeja.", "Só vale ao minimizar: pausa o desenho das contas enquanto a janela estiver minimizada. Escondida na bandeja, o desenho já pausa sempre, com esta opção ligada ou não.");
      assert!(!t.contains("ou esconder a janela") && !t.contains("minimizada ou na bandeja"), "index.html: ainda diz que Ocultar jogos governa a bandeja");
      tirar(
        &t,
        r#"            <button type="button" role="tab" id="tab-password" data-panel="password-panel" title="Bloqueio" aria-label="Bloqueio" aria-controls="password-panel"><span class="tab-icon icon-slot" aria-hidden="true" data-icon="escudo"></span><span class="tab-label">Bloqueio</span></button>"#,
      )
    }
    "renderer.js" => {
      let t = texto;
      let t = tirar(t, "const estritoSites = document.querySelector('#estrito-sites');\nbind(estritoSites, () => command('estrito-sites', estritoSites.checked));\n");
      let t = tirar(
        &t,
        concat!(
          "const passwordForm = document.querySelector('#password-settings');\n",

          "const pw = id => document.getElementById(id);\n",

          "let passwordSnapshot;\n",

          "function clearPasswords() {\n",

          "  if (document.activeElement?.dataset.binding) document.activeElement.blur();\n",

          "  for (const id of ['pw-current','pw-new','pw-confirm']) pw(id).value = '';\n",

          "  pw('pw-result').textContent = '';\n",

          "}\n",

          "// Ao bloquear o app, o rascunho do link/token dos avisos também sai da tela. Salvar ou remover a senha local\n",

          "// NÃO apaga esse rascunho: a senha pode falhar e o campo é de outra configuração.\n",

          "function clearOnLock() { clearPasswords(); pw('remote-secret').value = ''; }\n",

          "window.poke.onClearPasswords?.(clearOnLock);\n",

          "async function passwordAction(name) {\n",

          "  const current = pw('pw-current').value;\n",

          "  const value = name === 'password-now' ? undefined : name === 'password-remove' ? {current} :\n",

          "    { current, password:pw('pw-new').value, confirmation:pw('pw-confirm').value, minutes:Number(pw('pw-idle').value) };\n",

          "  clearPasswords();\n",

          "  mobileView.clearPasswords();\n",

          "  try { await window.poke.command(name,value); pw('pw-result').textContent = name === 'password-now' ? '' : 'Proteção atualizada.'; }\n",

          "  catch (error) { pw('pw-result').textContent = errorText(error); }\n",

          "}\n",

          "passwordForm.onsubmit = e => { e.preventDefault(); void passwordAction('password-save'); };\n",

          "pw('pw-lock').onclick = () => passwordAction('password-now');\n",

          "pw('pw-remove').onclick = () => passwordAction('password-remove');\n",
        ),
      );
      let t = tirar(
        &t,
        "  const privacy = state.passwordLock || {enabled:false, minutes:0};\n  if (JSON.stringify(privacy) !== passwordSnapshot) {\n    passwordSnapshot = JSON.stringify(privacy);\n    pw('current-label').hidden = pw('pw-lock').hidden = pw('pw-remove').hidden = !privacy.enabled;\n    pw('pw-idle').value = String(privacy.minutes);\n  }\n",
      );
      let t = tirar(&t, "window.poke.onClearPasswords?.(() => { historySection.open = false; clearHistoryView(); });\n");
      let t = trocar(&t, "if (!state || state.locked) return;", "if (!state) return;");
      let t = trocar(&t, "if (!lastState || lastState.locked || lastState.headerHidden) return;", "if (!lastState || lastState.headerHidden) return;");
      tirar(&t, "  estritoSites.checked = state.estritoSites === true;\n")
    }
    "pages.js" => {
      let t = tirar(texto, "'password-panel', ");
      assert!(!t.contains("password-panel"), "{nome}: ainda lista o painel da senha");
      t
    }
    "setup-view.js" => {
      let t = trocar(texto, "if (!current?.setupOpen || current.locked) {", "if (!current?.setupOpen) {");
      assert!(!t.contains("current.locked"), "{nome}: ainda consulta locked");
      t
    }
    "mobile-access-view.js" => {
      // O bloco do estado do painel é trocado INTEIRO (do `const lock` até o último `else if`): cortar linha a
      // linha deixou um `else if` sem `if` (SyntaxError) na rodada anterior. Sem senha neste app, o acesso pelo
      // celular nunca fica disponível (o painel é escondido por ponte.js); a API (panelView/createMobileAccessView)
      // continua a mesma, que o renderer.js espera.
      let ini = texto.find("    const lock = s.passwordLock").unwrap_or_else(|| panic!("{nome}: o início do estado do painel mudou em src/"));
      let fim_marca = "    return {\n      available, password, locked, canAdmin,";
      let fim = texto[ini..].find(fim_marca).unwrap_or_else(|| panic!("{nome}: o fim do estado do painel mudou em src/")) + ini;
      assert!(texto[ini..fim].contains("else if (!password) reason = 'Configure uma senha"), "{nome}: o trecho da senha mudou em src/");
      let bloco = concat!(
        "    const available = access.available === true;\n",
        "    // Sem senha no app (retirada a pedido do dono): o acesso pelo celular fica sempre indisponível.\n",
        "    const password = false;\n",
        "    const locked = false;\n",
        "    const canAdmin = false;\n",
        "    const reason = 'Indisponível neste aplicativo.';\n",
      );
      let t = format!("{}{}{}", &texto[..ini], bloco, &texto[fim..]);
      let t = trocar(&t, "// \"Disponível\" só quando a versão beta está instalada, há senha e o app está aberto.", "// Sem senha neste app: o painel nunca fica disponível (ver o corte no build.rs do app).");
      let t = trocar(&t, "Precisa de senha no app, Tailscale e esta versão beta instalada. ", "");
      for marca in ["s.passwordLock", "s.locked", "está bloqueado", "Precisa de senha", "Configure uma senha", "lock.enabled"] {
        assert!(!t.contains(marca), "{nome}: ainda consulta a senha ({marca})");
      }
      t
    }
    _ => texto.to_owned(),
  };
  // Nada do que promete senha pode sobrar na tela embutida. O "password" de type="password" no campo do
  // link do celular não é promessa: o campo continua existindo, escondido com o painel do celular.
  let proibido: &[&str] = match nome {
    "index.html" => &["password.css", "tab-password", "password-panel", "pw-current", "Bloqueio por senha", "estrito-sites", "Precisa de senha"],
    "renderer.js" => &["estrito-sites", "password", "passwordLock", "onClearPasswords", "state.locked", "lastState.locked"],
    _ => &[],
  };
  for marca in proibido {
    assert!(!t.contains(marca), "{nome}: ainda promete senha ({marca})");
  }
  t
}

fn main() {
  let (origem, destino) = (Path::new("../../src"), Path::new("telas"));
  println!("cargo:rerun-if-changed=../../src");
  println!("cargo:rerun-if-changed=ponte.js");
  let mut arquivos: BTreeSet<String> = PAGINAS.iter().map(|p| p.to_string()).collect();
  for p in PAGINAS {
    let cru = fs::read_to_string(origem.join(p)).unwrap_or_else(|e| panic!("{p}: {e}"));
    // O índice de referências vem da tela JÁ sem a senha: o password.css dela não entra na cópia.
    let html = sem_senha(p, &cru);
    for a in pedidos(&html) {
      assert!(a.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'.') && (a.ends_with(".js") || a.ends_with(".css")), "{p} pede {a}");
      arquivos.insert(a.to_string());
    }
  }
  for e in fs::read_dir(origem.join("assets/fonts")).expect("fontes").flatten() {
    arquivos.insert(format!("assets/fonts/{}", e.file_name().to_string_lossy()));
  }
  let _ = fs::remove_dir_all(destino);
  fs::create_dir_all(destino.join("assets/fonts")).expect("pasta telas");
  for a in &arquivos {
    if matches!(a.as_str(), "index.html" | "renderer.js" | "pages.js" | "setup-view.js" | "mobile-access-view.js") {
      let texto = fs::read_to_string(origem.join(a)).unwrap_or_else(|e| panic!("{a}: {e}"));
      fs::write(destino.join(a), sem_senha(a, &texto)).unwrap_or_else(|e| panic!("{a}: {e}"));
    } else {
      fs::copy(origem.join(a), destino.join(a)).unwrap_or_else(|e| panic!("{a}: {e}"));
    }
  }

  let comandos = tauri_build::AppManifest::new().commands(&["comando"]);
  tauri_build::try_build(tauri_build::Attributes::new().app_manifest(comandos)).expect("tauri-build");
}
