const MB = 1024 * 1024;

/** Limits enforced by the server and shown by the client. */
export const LIMITS = {
  passwordMin: 8,
  /** bcrypt ignores everything after 72 bytes, so longer passwords are refused. */
  passwordMaxBytes: 72,
  usernameMin: 3,
  usernameMax: 20,
  displayNameMax: 50,
  bioMax: 200,
  messageMax: 4000,
  groupNameMax: 60,
  groupMembersMax: 100,
  reportDetailsMax: 1000,
  avatarBytes: 2 * MB,
  attachmentBytes: 10 * MB,
  voiceBytes: 5 * MB,
  voiceMs: 5 * 60 * 1000,
  waveformBars: 48,
  messagePage: 30,
} as const;

export const CSRF_COOKIE = 'csrf_token';
export const CSRF_HEADER = 'X-CSRF-Token';
