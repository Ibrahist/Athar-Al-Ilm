import client from './client'

export const authApi = {
  register: (email, username, password, fullName) =>
    client.post('/auth/register/', { email, username, password, full_name: fullName })
      .then(r => r.data),

  login: (email, password) =>
    client.post('/auth/login/', { email, password })
      .then(r => r.data),

  googleConfig: () =>
    client.get('/auth/google/config/').then(r => r.data),

  googleLogin: (idToken) =>
    client.post('/auth/google/', { id_token: idToken }).then(r => r.data),

  // The server blacklists the refresh token. Never retried on 401: a stale
  // access token here must not trigger a refresh just to log out.
  logout: (refresh) =>
    client.post('/auth/logout/', { refresh }, { skipAuthRefresh: true }).then(r => r.data),

  getProfile: () =>
    client.get('/auth/profile/').then(r => r.data),

  updateProfile: (data) =>
    client.patch('/auth/profile/', data).then(r => r.data),

  verifyEmail: (token) =>
    client.post('/auth/verify-email/', { token }).then(r => r.data),

  resendVerification: (email) =>
    client.post('/auth/resend-verification/', email ? { email } : {}).then(r => r.data),

  forgotPassword: (email) =>
    client.post('/auth/forgot-password/', { email }).then(r => r.data),

  resetPassword: (token, password) =>
    client.post('/auth/reset-password/', { token, password }).then(r => r.data),
}
