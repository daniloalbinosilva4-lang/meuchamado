import fs from 'node:fs';
import path from 'node:path';

const srcPath = path.resolve('src/data/giftsData.ts');
const destPath = path.resolve('apps/mobile/src/constants/giftsData.ts');

const src = fs.readFileSync(srcPath, 'utf8');

// Replace top interfaces with import
const regexInterfaces = /export interface Gift \{[\s\S]*?export const GIFTS: Gift\[\] =/;
let modified = src.replace(
  regexInterfaces,
  'import { SpiritualGiftDefinition, GiftQuestion } from "../types/gifts.js";\n\nexport const GIFTS: SpiritualGiftDefinition[] ='
);

const regexQuestionInterface = /export interface Question \{[\s\S]*?export const QUESTIONS: Question\[\] =/;
modified = modified.replace(
  regexQuestionInterface,
  'export const QUESTIONS: GiftQuestion[] ='
);

fs.writeFileSync(destPath, modified, 'utf8');
console.log('Mobile giftsData.ts written successfully, bytes:', modified.length);
