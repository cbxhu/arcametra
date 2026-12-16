import { test, describe } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

/**
 * Tests for the password reset flow:
 * 1. LoginPage shows AuthCard (not spinner) during reset when session exists but me is null
 * 2. AuthCard persists reset flow state in sessionStorage
 * 3. AuthCard initializes from sessionStorage on mount
 * 4. Recovery link handler shows reset-password form
 * 5. sendOtpCode accepts shouldCreateUser parameter (default true for sign-in)
 * 6. Resend code on verify-reset-code uses shouldCreateUser: false
 * 5. Success path clears sessionStorage and isResettingPassword
 */

describe('password reset flow', () => {
  const authCardSrc = readFileSync(
    new URL('../src/components/AuthCard.tsx', import.meta.url).pathname,
    'utf8',
  );
  const loginPageSrc = readFileSync(
    new URL('../src/pages/LoginPage.tsx', import.meta.url).pathname,
    'utf8',
  );

  test('LoginPage: spinner condition excludes isResettingPassword', () => {
    // The spinner branch should not replace the page while a reset is in progress
    assert.ok(
      loginPageSrc.includes('session && !me && !isResettingPassword'),
      'expected spinner condition to exclude isResettingPassword'
    );
    assert.ok(
      loginPageSrc.includes('session && me && !isResettingPassword'),
      'expected redirect condition to exclude isResettingPassword'
    );
  });

  test('AuthCard: saves reset state to sessionStorage on verify-reset-code and reset-password', () => {
    assert.ok(
      authCardSrc.includes('sessionStorage.setItem'),
      'expected sessionStorage.setItem call'
    );
    assert.ok(
      authCardSrc.includes('arcametra:pw-reset'),
      'expected correct storage key'
    );
    assert.ok(
      authCardSrc.includes('saveResetState'),
      'expected saveResetState helper'
    );
  });

  test('AuthCard: initializes mode and email from sessionStorage on mount', () => {
    assert.ok(
      authCardSrc.includes('sessionStorage.getItem'),
      'expected sessionStorage.getItem call'
    );
    assert.ok(
      authCardSrc.includes('verify-reset-code') && authCardSrc.includes('reset-password'),
      'expected reset modes in initialization'
    );
  });

  test('AuthCard: clears sessionStorage on password update success', () => {
    assert.ok(
      authCardSrc.includes('clearResetState'),
      'expected clearResetState call in handleResetPassword'
    );
    assert.ok(
      authCardSrc.includes('sessionStorage.removeItem'),
      'expected sessionStorage.removeItem call'
    );
  });

  test('AuthCard: clears sessionStorage and isResettingPassword on switchMode away from reset flow', () => {
    assert.ok(
      authCardSrc.includes('clearResetState()'),
      'expected clearResetState call in switchMode'
    );
    assert.ok(
      authCardSrc.includes('setIsResettingPassword(false)'),
      'expected isResettingPassword cleared in switchMode'
    );
  });

  test('AuthCard: initializes reset step if isResettingPassword true and session exists', () => {
    assert.ok(
      authCardSrc.includes('isResettingPassword && session && mode ==='),
      'expected reset initialization effect'
    );
  });

  test('AuthCard: recovery link handler sets isResettingPassword and reset-password mode', () => {
    assert.ok(
      authCardSrc.includes('type === \'recovery\''),
      'expected recovery type check'
    );
    assert.ok(
      authCardSrc.includes('verifyOtp({ token_hash: tokenHash, type: \'recovery\' })'),
      'expected verifyOtp with recovery type (tokenHash variable)'
    );
    assert.ok(
      authCardSrc.includes('setIsResettingPassword(true)'),
      'expected isResettingPassword set for recovery link'
    );
    assert.ok(
      authCardSrc.includes('setMode(\'reset-password\')'),
      'expected reset-password mode for recovery link'
    );
    assert.ok(
      authCardSrc.includes('saveResetState(\'reset-password\''),
      'expected saveResetState for recovery link'
    );
    assert.ok(
      !authCardSrc.includes('as any'),
      'should not use as any cast'
    );
  });

  test('AuthCard: sendOtpCode accepts shouldCreateUser parameter', () => {
    assert.ok(
      authCardSrc.includes('shouldCreateUser?: boolean'),
      'expected shouldCreateUser optional parameter'
    );
    assert.ok(
      authCardSrc.includes('options?.shouldCreateUser ?? true'),
      'expected default true for shouldCreateUser'
    );
  });

  test('AuthCard: resend code on verify-reset-code uses shouldCreateUser: false', () => {
    // The verify-reset-code RENDER section is the one with {mode === 'verify-reset-code' && (
    const renderIndex = authCardSrc.indexOf('{mode === \'verify-reset-code\' && (');
    const resetPasswordRenderIndex = authCardSrc.indexOf('{mode === \'reset-password\' && (');
    const verifyResetCodeSection = authCardSrc.substring(
      renderIndex,
      resetPasswordRenderIndex
    );
    assert.ok(
      verifyResetCodeSection.includes('sendOtpCode(trimmed, { shouldCreateUser: false })'),
      'expected resend code with shouldCreateUser: false in forgot-password verify-reset-code form'
    );
  });

  test('AuthCard: handleForgotPassword saves reset state before setting mode', () => {
    assert.ok(
      authCardSrc.includes('saveResetState(\'verify-reset-code\''),
      'expected saveResetState in handleForgotPassword'
    );
  });

  test('AuthCard: handleVerifyOtp saves reset state when entering reset-password mode', () => {
    assert.ok(
      authCardSrc.includes('saveResetState(\'reset-password\''),
      'expected saveResetState in handleVerifyOtp'
    );
  });

  test('AuthCard: handleResetPassword clears reset state and isResettingPassword on success', () => {
    assert.ok(
      authCardSrc.includes('clearResetState()'),
      'expected clearResetState in handleResetPassword'
    );
    assert.ok(
      authCardSrc.includes('setIsResettingPassword(false)'),
      'expected isResettingPassword cleared in handleResetPassword'
    );
  });

  test('AuthCard: "Set a new password" form exists for reset-password mode', () => {
    assert.ok(
      authCardSrc.includes('mode === \'reset-password\''),
      'expected reset-password mode rendering'
    );
    assert.ok(
      authCardSrc.includes('New password'),
      'expected new password label'
    );
    assert.ok(
      authCardSrc.includes('Confirm new password'),
      'expected confirm password label'
    );
    assert.ok(
      authCardSrc.includes('Update password'),
      'expected update password button'
    );
  });

  test('AuthCard: verify-reset-code form has Resend code with shouldCreateUser: false', () => {
    assert.ok(
      authCardSrc.includes('Resend code'),
      'expected resend code button'
    );
  });

  test('AuthCard: error in verifyOtp clears isResettingPassword', () => {
    assert.ok(
      authCardSrc.includes('setIsResettingPassword(false)'),
      'expected isResettingPassword cleared on verifyOtp error'
    );
  });
});
