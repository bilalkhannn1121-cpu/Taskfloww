const User = require('../models/User');
const { signToken } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');
const { AppError, isValidEmail } = require('../utils/validation');

const signup = asyncHandler(async (req, res) => {
  const { name, email, password } = req.body || {};

  if (typeof name !== 'string' || name.trim().length < 2) {
    throw new AppError('Name must be at least 2 characters long', 400);
  }

  if (!isValidEmail(email)) {
    throw new AppError('Please provide a valid email address', 400);
  }

  if (typeof password !== 'string' || password.length < 6) {
    throw new AppError('Password must be at least 6 characters long', 400);
  }

  const normalizedEmail = email.trim().toLowerCase();
  const existingUser = await User.findOne({ email: normalizedEmail });
  if (existingUser) {
    throw new AppError('An account with this email already exists', 409);
  }

  const user = await User.create({
    name: name.trim(),
    email: normalizedEmail,
    password
  });

  const token = signToken(user._id.toString());

  res.status(201).json({
    token,
    user: user.toPublicJSON()
  });
});

const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body || {};

  if (!isValidEmail(email) || typeof password !== 'string' || password.length === 0) {
    throw new AppError('Email and password are required', 400);
  }

  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail }).select('+password');

  if (!user || !(await user.comparePassword(password))) {
    throw new AppError('Invalid email or password', 401);
  }

  const token = signToken(user._id.toString());

  res.status(200).json({
    token,
    user: user.toPublicJSON()
  });
});

const getMe = asyncHandler(async (req, res) => {
  res.status(200).json({
    user: req.user.toPublicJSON()
  });
});

module.exports = {
  signup,
  login,
  getMe
};
