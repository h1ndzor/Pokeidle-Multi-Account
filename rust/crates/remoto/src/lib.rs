//! Alertas remotos e acesso pelo celular: as partes puras de `src/remote-alerts.js`,
//! `src/mobile-auth.js` (com a leitura do corpo de `src/mobile-server.js`) e `src/mobile-snapshot.js`.
//! Rede, cripto, relógio e preferências entram por trait; nada aqui abre conexão nem arquivo.
//! A cripto de produção é [`cripto::CriptoReal`] (RustCrypto); o único acesso ao sistema é o sorteio.
pub mod cripto;
pub mod js;
// O leitor igual ao `JSON.parse` vive no registro (o `Js::parse` usa o mesmo);
// reexportado aqui para o caminho `remoto::jsjson` seguir válido.
pub use registro::jsjson;
pub mod jsurl;
pub mod mobile_actions;
pub mod mobile_auth;
pub mod mobile_snapshot;
pub mod remote_alerts;
