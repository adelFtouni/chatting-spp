import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { keys, queryClient } from '../src/api/queries';
import { LoginPage } from '../src/auth/LoginPage';
import { RegisterPage } from '../src/auth/RegisterPage';
import { ProtectedRoute, PublicOnlyRoute, VerifiedRoute } from '../src/auth/routes';
import { failure, json, ME } from './fixtures';

const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();

beforeEach(() => {
  queryClient.clear();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  document.cookie = 'csrf_token=token';
});

function open(path: string) {
  const router = createMemoryRouter(
    [
      {
        element: <ProtectedRoute />,
        children: [
          {
            element: <VerifiedRoute />,
            children: [{ path: 'c/:id', element: <p>The chat</p> }],
          },
        ],
      },
      {
        element: <PublicOnlyRoute />,
        children: [
          { path: 'login', element: <LoginPage /> },
          { path: 'register', element: <RegisterPage /> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

describe('signing in', () => {
  it('asks visitors to log in and then returns them to the page they wanted', async () => {
    queryClient.setQueryData(keys.me, null);
    // Unverified, so the page does not open a socket.
    fetchMock.mockResolvedValue(json({ ...ME, emailVerified: false }));
    const router = open('/c/123');
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText('Email or username'), 'alice');
    await user.type(screen.getByLabelText('Password'), 'correct horse 1');
    await user.click(screen.getByRole('button', { name: 'Log in' }));

    await screen.findByRole('heading', { name: 'Verify your email address' });
    expect(router.state.location.pathname).toBe('/c/123');
    expect(screen.queryByText('The chat')).not.toBeInTheDocument();
  });

  it('shows why a login failed', async () => {
    queryClient.setQueryData(keys.me, null);
    fetchMock.mockResolvedValue(failure(401, 'INVALID_CREDENTIALS', 'Wrong email or password'));
    open('/login');
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText('Email or username'), 'alice');
    await user.type(screen.getByLabelText('Password'), 'wrong1234');
    await user.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong email or password');
  });
});

describe('registration', () => {
  it('checks the form before sending anything', async () => {
    queryClient.setQueryData(keys.me, null);
    open('/register');
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText('Email'), 'not an email');
    await user.type(screen.getByLabelText('Password'), 'short');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByLabelText('Email')).toBeInvalid();
    expect(screen.getByLabelText('Password')).toBeInvalid();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows errors from the server next to the field they are about', async () => {
    queryClient.setQueryData(keys.me, null);
    fetchMock.mockResolvedValue(
      failure(409, 'CONFLICT', 'Already in use', [
        { path: 'body.username', message: 'This username is taken' },
      ]),
    );
    open('/register');
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText('Display name'), 'Alice');
    await user.type(screen.getByLabelText('Username'), 'alice');
    await user.type(screen.getByLabelText('Email'), 'alice@example.com');
    await user.type(screen.getByLabelText('Password'), 'longenough1');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByText('This username is taken')).toBeInTheDocument();
    expect(screen.getByLabelText('Username')).toHaveAccessibleDescription('This username is taken');
  });
});
