// A /hunt for PokeIdle no app em Rust, só para consulta (Termos de 28/12/2026). Confere no texto do código o que a regra
// pede: só a /hunt entra (o Rotom Sniper continua recusado), nada de atualização sozinha, nada lê a /hunt para agir, a tela
// avisa o risco, e extensão só no navegador das contas. O comportamento está em rust/crates/ponte/tests/extensoes.rs (núcleo,
// com arquivos de verdade), rust/app/ci/telas.test.cjs (telas reais em Chromium) e rust/app/src/autoteste.rs (CI do Windows).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const raiz = path.join(__dirname, '..');
const ler = nome => fs.readFileSync(path.join(raiz, nome), 'utf8');
const catalogo = ler('rust/crates/ponte/src/catalogo.rs');
const extensoes = ler('rust/crates/ponte/src/extensoes.rs');
const nucleo = ler('rust/crates/ponte/src/nucleo.rs');
const ponte = ler('rust/app/ponte.js');
const app = ler('rust/app/src/app.rs');
const navegador = ler('rust/app/src/navegador.rs');
const lista = nome => catalogo.split(`pub const ${nome}:`)[1].split('];')[0];

test('só os três pedidos da /hunt funcionam; o Sniper, a pasta escolhida e a atualização sozinha são proibidos', () => {
  for (const nome of ['hunt-import', 'hunt-enabled', 'hunt-remove']) {
    assert.match(lista('FUNCIONAM'), new RegExp(`"${nome}"`), nome);
    assert.doesNotMatch(lista('PROIBIDOS'), new RegExp(`"${nome}"`), nome);
  }
  for (const nome of ['sniper-import', 'sniper-folder', 'sniper-enabled', 'sniper-remove', 'sniper-auto-update', 'sniper-cockpit', 'sniper-copy', 'hunt-auto-update', 'hunt-folder']) {
    assert.match(lista('PROIBIDOS'), new RegExp(`"${nome}"`), nome);
    assert.doesNotMatch(lista('FUNCIONAM'), new RegExp(`"${nome}"`), nome);
  }
  // O núcleo manda ao módulo só os pedidos hunt-*, e ele recusa o que não for.
  assert.match(nucleo, /nome if nome\.starts_with\("hunt-"\) => return self\.da_extensao\(nome, valor\),/);
  assert.doesNotMatch(nucleo, /starts_with\("sniper-"\)/);
  assert.match(extensoes, /let Some\(acao\) = nome\.strip_prefix\("hunt-"\) else \{ return Err\(crate::catalogo::PROIBIDO\.into\(\)\) \};/);
});

test('a única extensão aceita é a /hunt da loja, do navegador, e só com o que a loja declara', () => {
  assert.match(extensoes, /pub enum Qual \{\s*Hunt,\s*\}/);
  assert.match(extensoes, /pub const ID_DA_HUNT: &str = "mhnplloljgchpfpcpbhmcokmnefodjnh";/);
  assert.match(extensoes, /Alvo \{ store_id: Some\(ID_DA_HUNT\), nome: copia::HUNT\.nome \}/);
  assert.doesNotMatch(extensoes, /copia::ROTOM\b|Qual::Sniper/);
  // Só do navegador: a pasta escolhida à mão saiu.
  assert.match(extensoes, /pub enum Origem \{[^}]*Navegador,\s*\}/);
  assert.doesNotMatch(extensoes + app, /Origem::Pasta|escolher_pasta/);
  // Nenhuma permissão, scripts só no jogo, o endereço de atualização da loja; marcas do Sniper recusam.
  assert.match(extensoes, /const LOJA: &str = "https:\/\/clients2\.google\.com\/service\/update2\/crx";/);
  assert.match(extensoes, /const SITE_DO_JOGO: &str = "https:\/\/pokeidle\.io\/\*";/);
  assert.match(extensoes, /const SEM_PERMISSAO: \[&str; 4\] = \["permissions", "optional_permissions", "host_permissions", "optional_host_permissions"\];/);
  assert.match(extensoes, /const CODIGO_DO_SNIPER: \[&\[u8\]; 2\] = \[b"rotom sniper", b"market\.comprar"\];/);
  // A escolha por conta só vale presa à impressão da cópia.
  assert.match(extensoes, /escolha\["impressao"\]\.as_str\(\) == Some\(impressao\)/);
});

test('sem atualização sozinha e sem ler a /hunt: o app só importa, liga, desliga e remove', () => {
  const estado = extensoes.split('pub(crate) fn estado(')[1].split('\n    }\n')[0];
  assert.match(estado, /"autoUpdate": false/);
  assert.doesNotMatch(extensoes + ponte + app, /auto[-_]?update"?\s*[:=]\s*true|hunt-auto-update'/i);
  // Ninguém lê o que a /hunt guarda na página nem o servidor dela, e nada troca a caça pelo endereço.
  for (const [nome, texto] of [['leitura.rs', ler('rust/crates/ponte/src/leitura.rs')], ['sonda.js', ler('rust/crates/ponte/src/sonda.js')], ['ponte.js', ponte], ['navegador.rs', navegador]]) {
    assert.doesNotMatch(texto, /pokeidle-hunt:|hunt-medidas|huntSlug|\?hunt=/, nome);
  }
});

test('a tela avisa o risco, vem desligada e é montada só pela ponte.js do Rust', () => {
  assert.match(ponte, /roda dentro da página do jogo, onde você também faz login/);
  assert.match(ponte, /envia medições das suas caças .* a um servidor do autor dela/);
  assert.match(ponte, /Vem desligada: ligue só nas contas em que quiser\./);
  assert.match(ponte, /Ela não se atualiza sozinha: para trocar de versão, importe de novo, e ligue de novo nas contas\./);
  assert.match(ponte, /Uma pasta copiada à mão não é aceita\./);
  for (const id of ['tab-hunt', 'hunt-panel', 'hunt-import', 'hunt-remove', 'rust-hunt-conta']) assert.ok(ponte.includes(`'${id}'`), id);
  assert.ok(!ponte.includes('hunt-folder') && !ponte.includes('Escolher pasta'), 'sem o botão da pasta escolhida');
  // As telas de src/ (compartilhadas com o app Electron) não ganham a /hunt.
  for (const arquivo of ['src/index.html', 'src/renderer.js', 'src/pages.js']) assert.doesNotMatch(ler(arquivo), /hunt-panel|tab-hunt|hunt-import/, arquivo);
});

test('extensão só no navegador das contas: telas, relatório e lives sempre sem', () => {
  assert.equal(app.match(/\.browser_extensions_enabled\(/g).length, 1);
  assert.match(app, /\.browser_extensions_enabled\(self\.extensoes\)/);
  assert.match(app, /let das_contas = Molde \{ janela: &janela, base, pasta: PASTA, extensoes: nucleo\.extensoes_ligadas\(\),/);
  assert.match(app, /let das_telas = Molde \{ janela: &janela, base, pasta: pasta_telas, extensoes: false,/);
  assert.match(app, /pasta: self\.pasta_telas, extensoes: false, argumentos: &self\.argumentos, tamanho: dentro \}\.tela\(Tela::Relatorio/);
  assert.match(app, /pasta: PASTA_LIVES, extensoes: false,/);
  assert.match(app, /fn pasta_das_telas\(extensoes: bool\) -> &'static str \{\s*if extensoes \{ PASTA_TELAS \} else \{ PASTA \}/);
  assert.equal(app.match(/navegador::acertar_extensoes\(/g).length, 1);
  assert.match(app, /navegador::acertar_extensoes\(&self\.contas\[conta\]\.webview, &pastas\)/);
  // No programa, a porta "desde o início" fica fechada: o navegador das contas só aceita com a /hunt conferida ao abrir.
  assert.match(nucleo, /fn extensoes_desde_o_inicio\(&self\) -> bool \{\n        false\n    \}/);
  assert.match(extensoes, /if !alguma && !desde_o_inicio \{\n            e\.desligadas = e\.desligadas\.or\(Some\(REABRIR\)\);/);
});

test('na CI do Windows, cada conta só vê os próprios dados e exatamente os rastros das extensões ligadas nela', () => {
  const autoteste = ler('rust/app/src/autoteste.rs');
  const guardado = ler('rust/app/src/guardado.rs');
  // Toda conferência do isolamento passa pela regra de guardado.rs, com a tabela da fase (testada em ponte/tests/autoteste_guardado.rs).
  assert.match(autoteste, /let rastros = if auto\.reler \{ guardado::NO_RELER \} else \{ guardado::NA_GRAVACAO \};/);
  assert.match(autoteste, /fn so_o_dela\(v: &Vista, valor: &str, rastros: &\[Rastro\]\) -> Result<String, String> \{\n  guardado::so_o_dela\(&avaliar\(v, LER_GUARDADO\)\?, valor, rastros\)\n\}/);
  const chamadas = [...autoteste.matchAll(/\bso_o_dela\((?!v: &Vista|&avaliar)[^\n]*/g)].map(m => m[0]);
  assert.equal(chamadas.length, 4, chamadas.join('\n'));
  for (const c of chamadas) assert.match(c, /^so_o_dela\([^,]+, &valor\((i|2)\), rastros\[\1\]\)/, c);
  assert.match(guardado, /pub const NA_GRAVACAO: \[&\[Rastro\]; 4\] = \[&\[\], &\[\], &\[\], &\[\]\];/);
  assert.match(guardado, /pub const NO_RELER: \[&\[Rastro\]; 4\] = \[&\[\], &\[\("hunt", None\)\], &\[\("hunt", None\), \("sniper", Some\(2\)\)\], &\[\("hunt", None\)\]\];/);
  // Os Snipers disfarçados de /hunt deixam rastro próprio: se rodarem em qualquer conta, o isolamento reprova.
  assert.match(autoteste, /const SNIPER_DISFARCADO: \(&str, &str, &str\) = \("disfarcado", /);
  assert.match(autoteste, /const SNIPER_NO_ID_DA_HUNT: \(&str, &str, &str\) = \("disfarce", "\/hunt for PokeIdle", ID_DA_HUNT\);/);
  assert.match(autoteste, /escrever_manifesto\(&onde\.join\("1\.0\.1_0"\), SNIPER_NO_ID_DA_HUNT, &disfarce\)/);
});

test('o guia diz em português simples o que a /hunt faz e o que não foi provado', () => {
  const guia = ler('rust/app/LEIA-ME.md');
  for (const t of ['/hunt', 'só para consulta', 'Rotom Sniper', 'faz login', 'servidor do autor', 'Feche e abra o programa', 'não se atualiza sozinha', 'Não confirmado',
    'Escolher pasta', 'volta desligada', 'assinatura da loja']) assert.ok(guia.includes(t), t);
});
