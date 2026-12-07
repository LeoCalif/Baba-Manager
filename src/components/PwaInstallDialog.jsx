export default function PwaInstallDialog({ canPromptInstall, isInstalled, onPromptInstall, onClose }) {
  return (
    <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section aria-labelledby="pwa-install-title" aria-modal="true" className="create-dialog" role="dialog">
        <div className="dialog-heading">
          <div>
            <span className="eyebrow">APLICATIVO (PWA)</span>
            <h2 id="pwa-install-title">Instalar Baba Manager</h2>
          </div>
          <button aria-label="Fechar" className="dialog-close" onClick={onClose} type="button">×</button>
        </div>
        {isInstalled ? (
          <p>O KLIF Baba Manager já está instalado e sendo executado em modo aplicativo neste dispositivo.</p>
        ) : (
          <div className="pwa-guide-body">
            <p>Instale o aplicativo na tela inicial do seu celular ou computador para abrir em tela cheia e ter acesso rápido na quadra.</p>
            {canPromptInstall && (
              <button className="primary-button pwa-direct-install" onClick={onPromptInstall} type="button">
                Instalar agora neste dispositivo
              </button>
            )}
            <div className="pwa-steps-card">
              <strong>Android (Chrome / Edge)</strong>
              <p>Toque no menu do navegador (⋮) e selecione <b>Adicionar à tela inicial</b> ou <b>Instalar aplicativo</b>.</p>
            </div>
            <div className="pwa-steps-card">
              <strong>iPhone / iPad (Safari)</strong>
              <p>Toque no botão <b>Compartilhar</b> (quadrado com seta para cima) e escolha <b>Adicionar à Tela de Início</b>.</p>
            </div>
          </div>
        )}
        <div className="dialog-actions">
          <button className="cancel-button" onClick={onClose} type="button">Fechar</button>
        </div>
      </section>
    </div>
  )
}
