import { createBrowserRouter } from 'react-router';
import { LoginPage } from './auth/LoginPage';
import { ForgotPasswordPage, ResetPasswordPage } from './auth/PasswordPages';
import { RegisterPage } from './auth/RegisterPage';
import { ProtectedRoute, PublicOnlyRoute, VerifiedRoute } from './auth/routes';
import { VerifyEmailPage } from './auth/VerifyEmailPage';
import { CallsPage } from './calls/CallsPage';
import { ChatLayout, NoChatSelected } from './chat/ChatLayout';
import { ChatPage } from './chat/ChatPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { SettingsPage } from './settings/SettingsPage';

export const router = createBrowserRouter([
  {
    element: <ProtectedRoute />,
    children: [
      {
        element: <VerifiedRoute />,
        children: [
          {
            element: <ChatLayout />,
            children: [
              { index: true, element: <NoChatSelected /> },
              { path: 'c/:conversationId', element: <ChatPage /> },
              { path: 'calls', element: <CallsPage /> },
            ],
          },
        ],
      },
      { path: 'settings', element: <SettingsPage /> },
    ],
  },
  {
    element: <PublicOnlyRoute />,
    children: [
      { path: 'login', element: <LoginPage /> },
      { path: 'register', element: <RegisterPage /> },
      { path: 'forgot-password', element: <ForgotPasswordPage /> },
    ],
  },
  // These work whether or not someone is signed in, because links open in any browser.
  { path: 'verify-email/:token', element: <VerifyEmailPage /> },
  { path: 'reset-password/:token', element: <ResetPasswordPage /> },
  { path: '*', element: <NotFoundPage /> },
]);
