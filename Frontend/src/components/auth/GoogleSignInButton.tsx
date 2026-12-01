import React from 'react';
import { useNavigate } from 'react-router-dom';
import { GoogleLogin, type CredentialResponse } from '@react-oauth/google';
import { useAuthStore } from '../../store/useAuthStore';

interface GoogleSignInButtonProps {
  redirectTo?: string;
  onError: (message: string) => void;
}

export const GoogleSignInButton: React.FC<GoogleSignInButtonProps> = ({
  redirectTo = '/',
  onError,
}) => {
  const navigate = useNavigate();
  const { loginWithGoogle } = useAuthStore();
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;

  if (!clientId) {
    return null;
  }

  const handleSuccess = async (credentialResponse: CredentialResponse) => {
    if (!credentialResponse.credential) {
      onError('Không nhận được thông tin xác thực từ Google.');
      return;
    }

    try {
      await loginWithGoogle(credentialResponse.credential);
      navigate(redirectTo, { replace: true });
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Đăng nhập Google thất bại. Vui lòng thử lại!';
      onError(msg);
    }
  };

  return (
    <div className="mt-5">
      <div className="relative flex items-center justify-center mb-4">
        <div className="border-t border-slate-200 w-full" />
        <span className="bg-white px-3 text-[11px] font-medium text-slate-400 uppercase whitespace-nowrap">
          Hoặc tiếp tục với
        </span>
        <div className="border-t border-slate-200 w-full" />
      </div>

      <div className="flex justify-center">
        <GoogleLogin
          onSuccess={handleSuccess}
          onError={() => onError('Đăng nhập Google thất bại hoặc đã bị hủy.')}
          theme="outline"
          size="large"
          shape="pill"
          width="320"
        />
      </div>
    </div>
  );
};

export default GoogleSignInButton;
