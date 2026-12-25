//! Quando uma página pode receber um arraste. No WebView2, recusar o que vem de fora (AllowExternalDrop desligado)
//! recusa também o arraste de um item da própria página. Por isso a trava fica SEMPRE fechada e só abre enquanto o
//! botão esquerdo está apertado desde um clique que começou dentro da página: com o botão preso ali, ninguém está
//! trazendo um arquivo de fora. Quem decide é o mouse visto pelo Windows; a página não participa.
//! Na dúvida, fica fechada: aí o arraste interno não funciona, mas nada de fora entra.

/// O navegador recebe o item logo que o botão é solto; depois desta sobra a trava volta.
pub const SOBRA_MS: u64 = 300;
/// O Windows pode levar um instante para mostrar o botão que o gancho acabou de ver.
const ASSENTAR_MS: u64 = 50;

/// Um bit por botão do mouse.
pub const ESQUERDO: u8 = 1;

pub enum Gesto {
    /// `pagina`: a página embaixo do mouse. `ocupado`: o Windows já mostrava outro botão apertado.
    Apertou { botao: u8, pagina: Option<isize>, ocupado: bool },
    Soltou { botao: u8 },
    /// De tempos em tempos enquanto aberta, para o caso de o gancho perder o aviso de botão solto.
    Relogio { apertado: bool },
}

struct Aberta {
    pagina: isize,
    /// None = o botão continua apertado.
    solto_em: Option<u64>,
    ultimo: u64,
}

#[derive(Default)]
pub struct Porta {
    apertados: u8,
    aberta: Option<Aberta>,
}

impl Porta {
    /// A única página que pode receber um arraste agora.
    pub fn aberta(&self) -> Option<isize> {
        self.aberta.as_ref().map(|a| a.pagina)
    }

    pub fn fechar(&mut self) {
        self.aberta = None;
    }

    pub fn gesto(&mut self, g: Gesto, agora: u64) {
        match g {
            Gesto::Apertou { botao, pagina, ocupado } => {
                let livre = self.apertados == 0 && !ocupado;
                self.apertados |= botao;
                // Todo aperto fecha o que estava aberto. Só o esquerdo, sozinho e dentro de uma página, abre.
                self.aberta = pagina.filter(|_| livre && botao == ESQUERDO).map(|pagina| Aberta { pagina, solto_em: None, ultimo: agora });
            }
            Gesto::Soltou { botao } => {
                self.apertados &= !botao;
                if let Some(a) = self.aberta.as_mut().filter(|a| botao == ESQUERDO && a.solto_em.is_none()) {
                    (a.solto_em, a.ultimo) = (Some(agora), agora);
                }
            }
            Gesto::Relogio { apertado } => {
                let Some(a) = self.aberta.as_mut() else { return };
                if agora.saturating_sub(a.ultimo) < ASSENTAR_MS {
                    return;
                }
                match a.solto_em {
                    None if !apertado => a.solto_em = Some(agora), // O aviso de solto se perdeu.
                    None => {}
                    // Um aperto que o gancho não viu pode ser o começo de um arraste de fora.
                    Some(t) if apertado || agora.saturating_sub(t) >= SOBRA_MS => self.aberta = None,
                    Some(_) => {}
                }
            }
        }
    }
}

#[cfg(test)]
mod testes {
    use super::*;
    const DIREITO: u8 = 2;

    fn apertou(p: &mut Porta, botao: u8, pagina: Option<isize>, t: u64) -> Option<isize> {
        p.gesto(Gesto::Apertou { botao, pagina, ocupado: false }, t);
        p.aberta()
    }
    fn soltou(p: &mut Porta, botao: u8, t: u64) -> Option<isize> {
        p.gesto(Gesto::Soltou { botao }, t);
        p.aberta()
    }
    fn relogio(p: &mut Porta, apertado: bool, t: u64) -> Option<isize> {
        p.gesto(Gesto::Relogio { apertado }, t);
        p.aberta()
    }

    #[test]
    fn abre_so_para_a_pagina_do_clique_e_volta_a_fechar() {
        let mut p = Porta::default();
        assert_eq!(p.aberta(), None);
        assert_eq!(apertou(&mut p, ESQUERDO, Some(7), 1000), Some(7));
        assert_eq!(relogio(&mut p, true, 9000), Some(7), "arraste demorado continua valendo");
        assert_eq!(soltou(&mut p, ESQUERDO, 9100), Some(7), "o item ainda precisa chegar");
        assert_eq!(relogio(&mut p, false, 9100 + SOBRA_MS - 1), Some(7));
        assert_eq!(relogio(&mut p, false, 9100 + SOBRA_MS), None);
    }

    #[test]
    fn arraste_que_comeca_fora_nunca_abre() {
        let mut p = Porta::default();
        assert_eq!(apertou(&mut p, ESQUERDO, None, 0), None);
        assert_eq!(relogio(&mut p, true, 500), None);
        assert_eq!(apertou(&mut p, ESQUERDO, Some(7), 600), None, "segundo mouse, com o primeiro ainda apertado");
        assert_eq!(soltou(&mut p, ESQUERDO, 700), None);
    }

    #[test]
    fn aperto_fora_fecha_na_hora_sem_esperar_a_sobra() {
        let mut p = Porta::default();
        apertou(&mut p, ESQUERDO, Some(7), 0);
        soltou(&mut p, ESQUERDO, 80);
        assert_eq!(apertou(&mut p, ESQUERDO, None, 90), None);
        soltou(&mut p, ESQUERDO, 100);
        assert_eq!(apertou(&mut p, ESQUERDO, Some(7), 110), Some(7));
        soltou(&mut p, ESQUERDO, 120);
        assert_eq!(apertou(&mut p, ESQUERDO, Some(8), 130), Some(8), "outra conta: a primeira fecha");
    }

    #[test]
    fn com_outro_botao_apertado_fica_fechada() {
        let mut p = Porta::default();
        assert_eq!(apertou(&mut p, DIREITO, Some(7), 0), None);
        assert_eq!(apertou(&mut p, ESQUERDO, Some(7), 10), None, "arraste de fora com o botão direito");
        soltou(&mut p, ESQUERDO, 20);
        soltou(&mut p, DIREITO, 30);
        assert_eq!(apertou(&mut p, ESQUERDO, Some(7), 40), Some(7));
        assert_eq!(apertou(&mut p, DIREITO, Some(7), 50), None, "fecha no meio");
        let mut p = Porta::default();
        p.gesto(Gesto::Apertou { botao: ESQUERDO, pagina: Some(7), ocupado: true }, 0);
        assert_eq!(p.aberta(), None, "botão que só o Windows viu");
    }

    #[test]
    fn aviso_perdido_nao_deixa_aberta() {
        let mut p = Porta::default();
        apertou(&mut p, ESQUERDO, Some(7), 0);
        assert_eq!(relogio(&mut p, false, ASSENTAR_MS - 1), Some(7), "o Windows ainda não mostrou o aperto");
        assert_eq!(relogio(&mut p, false, 100), Some(7));
        assert_eq!(relogio(&mut p, false, 100 + SOBRA_MS), None, "o solto não foi visto");
        let mut p = Porta::default();
        apertou(&mut p, ESQUERDO, Some(7), 0);
        soltou(&mut p, ESQUERDO, 100);
        assert_eq!(relogio(&mut p, true, 160), None, "aperto novo que o gancho não viu");
    }
}
