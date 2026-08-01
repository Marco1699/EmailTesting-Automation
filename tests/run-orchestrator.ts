#!/usr/bin/env tsx
/**
 * Email QA Orchestrator - Semantic Review Only
 * Prints how to invoke the Email QA Orchestrator agent for the configured source.
 */

import { getSource, getSourceDisplay } from './helpers/source-loader';

async function main() {
  const { kind } = getSource();
  console.log(`📄 Source: ${getSourceDisplay()}\n`);
  console.log('🤖 To invoke the Email QA Orchestrator agent:\n');
  console.log('In Copilot Chat, select "Email QA Orchestrator" and type:');
  if (kind === 'figma') {
    console.log(`   QA the Figma file ${getSourceDisplay()}\n`);
  } else {
    console.log(`   QA ${getSourceDisplay()}\n`);
  }
  console.log('The agent will:');
  console.log('  1. Parse the email data (Figma or PDF, same shape)');
  console.log('  2. Delegate to 3 specialist agents:');
  console.log('     - Copy Reviewer (grammar, claims, alt-text)');
  console.log('     - URL Reviewer (link destinations, semantic correctness)');
  console.log('     - Date & Event Reviewer (dates, events, coherence)');
  console.log('  3. Generate the combined QA report\n');
  console.log('Note: the orchestrator is invoked from chat. This script is for reference only.\n');
}

main();
