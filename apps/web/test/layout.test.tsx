import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderApp } from './render';

// The styles are not applied here: the bottom bar of a phone and the sidebar are both on the page.
async function openMenu(user: ReturnType<typeof renderApp>['user']) {
  await user.click(screen.getByRole('button', { name: 'Menu' }));
  return within(await screen.findByRole('dialog', { name: 'Navigation principale' }));
}

describe('navigation on a phone', () => {
  it('opens the menu from the bottom bar and closes it on the page chosen', async () => {
    const { user, router } = renderApp('/');

    const menu = await openMenu(user);
    await user.click(menu.getByRole('link', { name: 'Journal' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Journal' })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();

    // Coming back to the page it was opened on does not reopen it.
    await router.navigate(-1);
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes the menu once a space created from it is open', async () => {
    const { user } = renderApp('/');

    const menu = await openMenu(user);
    await user.click(menu.getByRole('button', { name: 'Nouvel espace' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Nouvel espace' }));
    await user.type(dialog.getByLabelText('Nom'), 'Guitare');
    await user.click(dialog.getByRole('button', { name: 'Commencer vide' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Guitare' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('opens the capture from the + of the bottom bar, or focuses the one of Aujourd’hui', async () => {
    const { user, router } = renderApp('/journal');
    const bar = within(screen.getByRole('navigation', { name: 'Raccourcis' }));

    await user.click(bar.getByRole('button', { name: 'Raconter' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Qu’as-tu fait ?' }));
    expect(document.activeElement).toBe(dialog.getByLabelText('Récit de ta séance'));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await user.click(bar.getByRole('link', { name: 'Aujourd’hui' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    await screen.findByRole('heading', { name: 'Qu’as-tu fait ?' });
    await user.click(bar.getByRole('button', { name: 'Raconter' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement?.id).toBe('capture-text');
  });
});
