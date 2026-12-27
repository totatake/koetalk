const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';

type TokenResponse = {
  access_token?: string;
  error?: string;
  error_description?: string;
};

type GoogleIdentityGlobal = {
  accounts?: {
    oauth2?: {
      initTokenClient: (config: {
        client_id: string;
        scope: string;
        callback: (response: TokenResponse) => void;
        error_callback?: (error: { type?: string; message?: string }) => void;
      }) => {
        requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
      };
    };
  };
};

let gisLoadPromise: Promise<void> | null = null;

function loadGisScript(): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('ブラウザ環境でのみGoogleログインを実行できます。'));
  }

  const existingGoogle = (window as Window & { google?: GoogleIdentityGlobal }).google;
  if (existingGoogle?.accounts?.oauth2?.initTokenClient) {
    return Promise.resolve();
  }

  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(
        new Error('Google認証スクリプトを読み込めませんでした。通信環境や広告ブロッカーを確認してください。')
      );
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

export async function requestDriveAccessToken(
  clientId: string,
  scopeUrl: string
): Promise<string> {
  const cleanedClientId = clientId.trim();
  if (!cleanedClientId) {
    throw new Error('先にGoogle OAuth クライアントIDを入力して保存してください。');
  }

  await loadGisScript();

  const googleObj = (window as Window & { google?: GoogleIdentityGlobal }).google;
  const initTokenClient = googleObj?.accounts?.oauth2?.initTokenClient;
  if (!initTokenClient) {
    throw new Error('Google Identity Servicesの初期化に失敗しました。');
  }

  return await new Promise<string>((resolve, reject) => {
    const client = initTokenClient({
      client_id: cleanedClientId,
      scope: scopeUrl,
      callback: (response) => {
        if (response.error || !response.access_token) {
          reject(
            new Error(
              response.error_description ||
                'Googleアカウントの許可が得られませんでした。もう一度お試しください。'
            )
          );
          return;
        }
        resolve(response.access_token);
      },
      error_callback: (err) => {
        reject(new Error(err.message || 'Google認証ポップアップがキャンセルされました。'));
      },
    });
    client.requestAccessToken({ prompt: '' });
  });
}
