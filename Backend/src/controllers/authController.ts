import type { Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { OAuth2Client } from 'google-auth-library';
import { User, type IUser } from '../models/User.js';
import type {
  RegisterRequestBody,
  LoginRequestBody,
  GoogleAuthRequestBody,
  RefreshTokenRequestBody,
  LogoutRequestBody,
  AuthJwtPayload
} from '../types/index.js';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

export class AuthController {
  /**
   * Helper function to generate Access Token (short-lived) & Refresh Token (long-lived)
   */
  public static generateTokens(user: IUser): TokenPair {
    const accessSecret = process.env.JWT_SECRET || 'default_jwt_secret';
    const refreshSecret = process.env.JWT_REFRESH_SECRET || `${accessSecret}_refresh`;
    const accessExpiresIn = (process.env.JWT_ACCESS_EXPIRES_IN || '1d') as any;
    const refreshExpiresIn = (process.env.JWT_REFRESH_EXPIRES_IN || '7d') as any;

    const accessPayload: AuthJwtPayload = {
      id: user._id.toString(),
      role: user.role,
      type: 'access'
    };

    const refreshPayload: AuthJwtPayload = {
      id: user._id.toString(),
      role: user.role,
      type: 'refresh'
    };

    const accessToken = jwt.sign(accessPayload, accessSecret, { expiresIn: accessExpiresIn });
    const refreshToken = jwt.sign(refreshPayload, refreshSecret, { expiresIn: refreshExpiresIn });

    return { accessToken, refreshToken };
  }

  public static async register(
    req: Request<Record<string, never>, unknown, RegisterRequestBody>,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { name, email, password, phoneNumber } = req.body;

      if (!name || !email || !password) {
        res.status(400).json({
          success: false,
          message: 'Họ tên, email và mật khẩu là bắt buộc'
        });
        return;
      }

      if (password.length < 6) {
        res.status(400).json({
          success: false,
          message: 'Mật khẩu phải có tối thiểu 6 ký tự'
        });
        return;
      }

      const existingUser = await User.findOne({ email: email.toLowerCase().trim() });
      if (existingUser) {
        res.status(400).json({
          success: false,
          message: 'Email này đã được sử dụng'
        });
        return;
      }

      const salt = await bcrypt.genSalt(10);
      const hashedPassword = await bcrypt.hash(password, salt);

      const newUser = await User.create({
        name: name.trim(),
        email: email.toLowerCase().trim(),
        password: hashedPassword,
        phoneNumber: phoneNumber ? phoneNumber.trim() : null,
        role: 'client'
      });

      // Generate Access & Refresh tokens
      const { accessToken, refreshToken } = AuthController.generateTokens(newUser);
      newUser.refreshToken = refreshToken;
      await newUser.save();

      res.status(201).json({
        success: true,
        accessToken,
        refreshToken,
        token: accessToken, // Maintain backward compatibility
        user: {
          id: newUser._id.toString(),
          name: newUser.name,
          email: newUser.email,
          role: newUser.role,
          phoneNumber: newUser.phoneNumber
        }
      });
    } catch (error) {
      next(error);
    }
  }

  public static async login(
    req: Request<Record<string, never>, unknown, LoginRequestBody>,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { email, password } = req.body;

      if (!email || !password) {
        res.status(400).json({
          success: false,
          message: 'Vui lòng cung cấp email và mật khẩu'
        });
        return;
      }

      const user = await User.findOne({ email: email.toLowerCase().trim() });
      if (!user || !user.password) {
        res.status(401).json({
          success: false,
          message: 'Email hoặc mật khẩu không chính xác'
        });
        return;
      }

      const isMatch = await bcrypt.compare(password, user.password);
      if (!isMatch) {
        res.status(401).json({
          success: false,
          message: 'Email hoặc mật khẩu không chính xác'
        });
        return;
      }

      // Generate Access & Refresh tokens
      const { accessToken, refreshToken } = AuthController.generateTokens(user);
      user.refreshToken = refreshToken;
      await user.save();

      res.status(200).json({
        success: true,
        accessToken,
        refreshToken,
        token: accessToken, // Maintain backward compatibility
        user: {
          id: user._id.toString(),
          name: user.name,
          email: user.email,
          role: user.role,
          phoneNumber: user.phoneNumber
        }
      });
    } catch (error) {
      next(error);
    }
  }

  public static async googleLogin(
    req: Request<Record<string, never>, unknown, GoogleAuthRequestBody>,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { credential } = req.body;
      if (!credential) {
        res.status(400).json({
          success: false,
          message: 'Thiếu thông tin xác thực Google (credential)'
        });
        return;
      }

      const clientId = process.env.GOOGLE_CLIENT_ID;
      if (!clientId) {
        res.status(500).json({
          success: false,
          message: 'Google OAuth chưa được cấu hình trên máy chủ'
        });
        return;
      }

      const client = new OAuth2Client(clientId);
      let payload;
      try {
        const ticket = await client.verifyIdToken({
          idToken: credential,
          audience: clientId
        });
        payload = ticket.getPayload();
      } catch {
        res.status(401).json({
          success: false,
          message: 'Token Google không hợp lệ hoặc đã hết hạn'
        });
        return;
      }

      if (!payload?.sub || !payload?.email || payload.email_verified === false) {
        res.status(401).json({
          success: false,
          message: 'Tài khoản Google chưa xác minh email'
        });
        return;
      }

      const normalizedEmail = payload.email.toLowerCase().trim();
      let user = await User.findOne({
        $or: [{ googleId: payload.sub }, { email: normalizedEmail }]
      });

      if (!user) {
        user = await User.create({
          name: payload.name?.trim() || normalizedEmail.split('@')[0],
          email: normalizedEmail,
          googleId: payload.sub,
          role: 'client'
        });
      } else if (!user.googleId) {
        user.googleId = payload.sub;
      }

      const { accessToken, refreshToken } = AuthController.generateTokens(user);
      user.refreshToken = refreshToken;
      await user.save();

      res.status(200).json({
        success: true,
        accessToken,
        refreshToken,
        token: accessToken,
        user: {
          id: user._id.toString(),
          name: user.name,
          email: user.email,
          role: user.role,
          phoneNumber: user.phoneNumber
        }
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Refresh Token Endpoint: Validates refresh token and generates a new pair (Rotation)
   */
  public static async refreshToken(
    req: Request<Record<string, never>, unknown, RefreshTokenRequestBody>,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const rawToken = req.body?.refreshToken || req.headers['x-refresh-token'];
      const refreshToken = typeof rawToken === 'string' ? rawToken.trim() : '';

      if (!refreshToken) {
        res.status(400).json({
          success: false,
          code: 'REFRESH_TOKEN_REQUIRED',
          message: 'Refresh token là bắt buộc'
        });
        return;
      }

      const accessSecret = process.env.JWT_SECRET || 'default_jwt_secret';
      const refreshSecret = process.env.JWT_REFRESH_SECRET || `${accessSecret}_refresh`;

      let decoded: AuthJwtPayload;
      try {
        decoded = jwt.verify(refreshToken, refreshSecret) as AuthJwtPayload;
      } catch {
        res.status(401).json({
          success: false,
          code: 'INVALID_REFRESH_TOKEN',
          message: 'Refresh token không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.'
        });
        return;
      }

      if (decoded.type && decoded.type !== 'refresh') {
        res.status(401).json({
          success: false,
          code: 'INVALID_TOKEN_TYPE',
          message: 'Token cung cấp không phải là Refresh Token'
        });
        return;
      }

      const user = await User.findById(decoded.id);
      if (!user) {
        res.status(404).json({
          success: false,
          message: 'Người dùng không tồn tại'
        });
        return;
      }

      // Check if provided refresh token matches the user's stored token (Revocation / Reuse protection)
      if (user.refreshToken && user.refreshToken !== refreshToken) {
        // Potential reuse attack detected: invalidate token
        user.refreshToken = null;
        await user.save();
        res.status(403).json({
          success: false,
          code: 'TOKEN_REUSE_DETECTED',
          message: 'Phát hiện phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.'
        });
        return;
      }

      // Generate new token pair (Token Rotation)
      const newTokens = AuthController.generateTokens(user);
      user.refreshToken = newTokens.refreshToken;
      await user.save();

      res.status(200).json({
        success: true,
        accessToken: newTokens.accessToken,
        refreshToken: newTokens.refreshToken,
        token: newTokens.accessToken // Backward compatibility
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Logout Endpoint: Invalidates stored refresh token
   */
  public static async logout(
    req: Request<Record<string, never>, unknown, LogoutRequestBody>,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const userId = req.user?.id;
      const rawToken = req.body?.refreshToken;
      const refreshToken = typeof rawToken === 'string' ? rawToken.trim() : '';

      if (userId) {
        await User.findByIdAndUpdate(userId, { refreshToken: null });
      } else if (refreshToken) {
        await User.findOneAndUpdate({ refreshToken }, { refreshToken: null });
      }

      res.status(200).json({
        success: true,
        message: 'Đăng xuất thành công'
      });
    } catch (error) {
      next(error);
    }
  }

  public static async getMe(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      if (!req.user) {
        res.status(401).json({
          success: false,
          message: 'Chưa đăng nhập'
        });
        return;
      }

      const user = await User.findById(req.user.id).select('-password');
      if (!user) {
        res.status(404).json({
          success: false,
          message: 'Không tìm thấy người dùng'
        });
        return;
      }

      res.status(200).json({
        success: true,
        user: {
          id: user._id.toString(),
          name: user.name,
          email: user.email,
          role: user.role,
          phoneNumber: user.phoneNumber,
          googleId: user.googleId,
          createdAt: user.createdAt,
          updatedAt: user.updatedAt
        }
      });
    } catch (error) {
      next(error);
    }
  }
}

export default AuthController;
