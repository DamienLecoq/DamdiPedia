import { act, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { listenForInstall, resetPwa, setUpdateReady } from '../src/pwa/state';
import { renderApp } from './render';

afterEach(() => {
  resetPwa();
});

/** The browser's offer to install, as Chrome and Edge send it. */
function installOffer(outcome: 'accepted' | 'dismissed') {
  const event = new Event('beforeinstallprompt', { cancelable: true });
  const prompt = vi.fn(() => Promise.resolve());
  Object.assign(event, { prompt, userChoice: Promise.resolve({ outcome }) });
  return { event, prompt };
}

describe('installable app', () => {
  it('says how to install the app when the browser offers nothing', async () => {
    renderApp('/reglages');
    const card = await screen.findByRole('region', { name: 'Application' });
    expect(within(card).getByText(/Partager, puis « Sur l’écran d’accueil »/)).toBeTruthy();
    expect(within(card).queryByRole('button')).toBeNull();
  });

  it('opens the browser’s install dialog, then says the app is installed', async () => {
    const target = new EventTarget() as Window;
    listenForInstall(target);
    const { user } = renderApp('/reglages');
    const card = await screen.findByRole('region', { name: 'Application' });

    const { event, prompt } = installOffer('accepted');
    act(() => {
      target.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    await user.click(within(card).getByRole('button', { name: 'Installer DamdiPedia' }));
    expect(prompt).toHaveBeenCalledTimes(1);
    // A prompt serves once: the browser's own icon remains.
    expect(within(card).queryByRole('button', { name: 'Installer DamdiPedia' })).toBeNull();

    act(() => {
      target.dispatchEvent(new Event('appinstalled'));
    });
    expect(within(card).getByText(/est installée sur cet appareil/)).toBeTruthy();
  });

  it('offers a new version, and switches to it when asked', async () => {
    const { user } = renderApp('/');
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByText('Une nouvelle version de DamdiPedia est prête.')).toBeNull();

    const apply = vi.fn();
    act(() => {
      setUpdateReady(apply);
    });
    const notice = screen.getByText('Une nouvelle version de DamdiPedia est prête.');
    await user.click(screen.getByRole('button', { name: 'Mettre à jour' }));
    expect(apply).toHaveBeenCalledTimes(1);
    expect(notice).toBeTruthy();
  });

  it('says when there is no network, and stops saying it when it is back', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    renderApp('/journal');
    expect(
      await screen.findByText('Pas de connexion : tes données s’afficheront dès son retour.'),
    ).toBeTruthy();
    online.mockReturnValue(true);
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(screen.queryByText(/Pas de connexion/)).toBeNull();
    online.mockRestore();
  });
});
