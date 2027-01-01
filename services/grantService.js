'use strict';

const { PermissionFlagsBits } = require('discord.js');

const { LIMITS } = require('../constants');
const { t } = require('../lang');
const { AppError } = require('../utils/errors');
const { logger } = require('../utils/logger');
const { applyPlaceholders } = require('../utils/placeholders');
const { truncate } = require('../utils/validators');

async function resolveGrantRole(guild, roleId) {
  const role = await guild.roles.fetch(roleId).catch(() => null);
  if (!role) throw new AppError('errors.roleNotFound');

  const me = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
  if (!me) throw new AppError('errors.roleNotManageable');
  if (!me.permissions.has(PermissionFlagsBits.ManageRoles)) throw new AppError('errors.roleNotManageable');
  if (role.managed || role.position >= me.roles.highest.position) throw new AppError('errors.roleNotManageable');
  return role;
}

async function grantUnit({ guild, member, unit, roleId, admin, guildConfig }) {
  const mode = guildConfig?.grant?.mode ?? 'none';
  const warnings = [];
  let role = null;
  let nickname = null;

  const configuredRoleId = guildConfig?.roles?.grant ?? null;
  const effectiveRoleId = roleId || configuredRoleId;
  const roleMode = mode === 'role' || mode === 'both';

  if (effectiveRoleId && (roleMode || Boolean(roleId))) {
    role = await resolveGrantRole(guild, effectiveRoleId);
    try {
      await member.roles.add(role, `Unit granted by ${admin?.username ?? 'unknown'}`);
    } catch (error) {
      logger.error('Failed to add grant role', error);
      throw new AppError('errors.roleNotManageable');
    }
  } else if (roleMode) {
    throw new AppError('errors.noGrantTarget');
  }

  if (mode === 'nickname' || mode === 'both') {
    const format = guildConfig?.grant?.nicknameFormat;
    if (!format) {
      warnings.push(t('errors.missingNicknameFormat'));
    } else {
      const rendered = truncate(
        applyPlaceholders(format, {
          unit,
          userName: member.user?.username ?? '',
          userTag: member.user?.tag ?? '',
          displayName: member.displayName ?? '',
          server: guild.name,
        }),
        LIMITS.nickname,
      ).trim();
      if (!rendered) {
        warnings.push(t('errors.missingNicknameFormat'));
      } else {
        try {
          await member.setNickname(rendered, `Unit granted by ${admin?.username ?? 'unknown'}`);
          nickname = rendered;
        } catch (error) {
          logger.warn('Failed to update member nickname', error);
          warnings.push(t('errors.nicknameFailed'));
        }
      }
    }
  }

  return { role, nickname, warnings };
}

module.exports = { grantUnit, resolveGrantRole };
