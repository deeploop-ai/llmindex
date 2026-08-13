#!/usr/bin/env node
import { ensureUserConfigExists } from '@mossbase/core';
import { runCli } from './cli.js';
import { handleCommandError } from './utils/errors.js';

ensureUserConfigExists();

runCli(process.argv.slice(2)).catch(handleCommandError);
