'use strict';

const { PermissionFlagsBits } = require('discord.js');

const { AppError } = require('./errors');

function hasPermissionBit(permissions, bit) {
  if (!permissions) return false;
  if (typeof permissions.has === 'function') return permissions.has(bit);
  if (typeof permissions === 'string' || typeof permissions === 'number' || typeof permissions === 'bigint') {
    try {
      const value = BigInt(permissions);
      const flag = BigInt(bit);
      return (value & flag) === flag;
    } catch (error) {
      return false;
    }
  }
  return false;
}

function hasSetupPermission(member) {
  const permissions = member?.permissions;
  return (
    hasPermissionBit(permissions, PermissionFlagsBits.Administrator) ||
    hasPermissionBit(permissions, PermissionFlagsBits.ManageGuild)
  );
}

function memberHasRole(member, roleId) {
  if (!roleId || !member?.roles) return false;
  if (typeof member.roles.cache?.has === 'function') return member.roles.cache.has(roleId);
  if (Array.isArray(member.roles)) return member.roles.includes(roleId);
  return false;
}

function isReviewer(member, guildConfig) {
  if (!member) return false;
  if (hasSetupPermission(member)) return true;
  return memberHasRole(member, guildConfig?.roles?.reviewer);
}

function assertSetupPermission(member) {
  if (!hasSetupPermission(member)) throw new AppError('errors.noPermission');
}

function assertReviewer(member, guildConfig) {
  if (!isReviewer(member, guildConfig)) throw new AppError('errors.notReviewer');
}

module.exports = { hasSetupPermission, isReviewer, assertSetupPermission, assertReviewer };
