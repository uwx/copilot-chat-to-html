import type { MarkedExtension, Tokens } from 'marked';
import { default as flourite, type DetectedLanguage, type Options as FluoriteOptions } from 'flourite';

/**
 * Represents the options for the `markedShiki` function.
 */
export type Options = {
    /**
     * Formats and highlights the code according to a specific coding style or
     * convention.
     *
     * @param code - The code to highlight.
     * @param lang - The language of the code.
     * @param props - Additional properties for code highlighting.
     * @returns A string representing the highlighted code.
     */
    highlight?: (code: string, lang: string, props: string[]) => string | Promise<string>;

    /**
     * The container template for the highlighted code.
     *
     * @default '%s'
     */
    container?: string;
};

export const SUPPORTED_LANGS = ['1c', '1c-query', 'abap', 'actionscript-3', 'ada', 'adoc', 'angular-html', 'angular-ts', 'apache', 'apex', 'apl', 'applescript', 'ara', 'asciidoc', 'asm', 'astro', 'awk', 'ballerina', 'bash', 'bat', 'batch', 'be', 'beancount', 'berry', 'bibtex', 'bicep', 'bird', 'bird2', 'blade', 'bsl', 'c', 'c#', 'c++', 'c3', 'cadence', 'cairo', 'cdc', 'cjs', 'clarity', 'clj', 'clojure', 'closure-templates', 'cmake', 'cmd', 'cobol', 'codeowners', 'codeql', 'coffee', 'coffeescript', 'common-lisp', 'console', 'coq', 'cpp', 'cql', 'crystal', 'cs', 'csharp', 'css', 'csv', 'cts', 'cue', 'cypher', 'd', 'dart', 'dax', 'desktop', 'diff', 'docker', 'dockerfile', 'dotenv', 'dream-maker', 'edge', 'elisp', 'elixir', 'elm', 'emacs-lisp', 'erb', 'erl', 'erlang', 'f', 'f#', 'f03', 'f08', 'f18', 'f77', 'f90', 'f95', 'fennel', 'fish', 'fluent', 'for', 'fortran-fixed-form', 'fortran-free-form', 'fs', 'fsharp', 'fsl', 'ftl', 'gd', 'gdresource', 'gdscript', 'gdshader', 'genie', 'gherkin', 'git-commit', 'git-rebase', 'gjs', 'gleam', 'glimmer-js', 'glimmer-ts', 'glsl', 'gn', 'gnuplot', 'go', 'gql', 'graphql', 'groovy', 'gts', 'hack', 'haml', 'handlebars', 'haskell', 'haxe', 'hbs', 'hcl', 'hjson', 'hlsl', 'hs', 'html', 'html-derivative', 'http', 'hurl', 'hxml', 'hy', 'imba', 'ini', 'jade', 'java', 'javascript', 'jinja', 'jison', 'jl', 'js', 'json', 'json5', 'jsonc', 'jsonl', 'jsonnet', 'jssm', 'jsx', 'julia', 'just', 'kdl', 'kotlin', 'kql', 'kt', 'kts', 'kusto', 'latex', 'lean', 'lean4', 'less', 'liquid', 'lisp', 'lit', 'llvm', 'log', 'logo', 'lua', 'luau', 'make', 'makefile', 'markdown', 'marko', 'matlab', 'mbt', 'mbti', 'md', 'mdc', 'mdx', 'mediawiki', 'mermaid', 'mips', 'mipsasm', 'mjs', 'mmd', 'mojo', 'moonbit', 'move', 'mts', 'nar', 'narrat', 'nextflow', 'nextflow-groovy', 'nf', 'nginx', 'nim', 'nix', 'nu', 'nushell', 'objc', 'objective-c', 'objective-cpp', 'ocaml', 'odin', 'openscad', 'pascal', 'perl', 'perl6', 'php', 'pkl', 'plsql', 'po', 'polar', 'postcss', 'pot', 'potx', 'powerquery', 'powershell', 'prisma', 'prolog', 'properties', 'proto', 'protobuf', 'ps', 'ps1', 'pug', 'puppet', 'purescript', 'py', 'python', 'ql', 'qml', 'qmldir', 'qss', 'r', 'racket', 'raku', 'razor', 'rb', 'reg', 'regex', 'regexp', 'rel', 'riscv', 'ron', 'rosmsg', 'rs', 'rst', 'ruby', 'rust', 'sas', 'sass', 'scad', 'scala', 'scheme', 'scss', 'sdbl', 'sh', 'shader', 'shaderlab', 'shell', 'shellscript', 'shellsession', 'smalltalk', 'solidity', 'soy', 'sparql', 'spl', 'splunk', 'sql', 'ssh-config', 'stata', 'styl', 'stylus', 'surql', 'surrealql', 'svelte', 'swift', 'system-verilog', 'systemd', 'talon', 'talonscript', 'tasl', 'tcl', 'templ', 'terraform', 'tex', 'tf', 'tfvars', 'toml', 'tres', 'ts', 'ts-tags', 'tscn', 'tsp', 'tsv', 'tsx', 'turtle', 'twig', 'typ', 'typescript', 'typespec', 'typst', 'v', 'vala', 'vb', 'verilog', 'vhdl', 'vim', 'viml', 'vimscript', 'vue', 'vue-html', 'vue-vine', 'vy', 'vyper', 'wasm', 'wenyan', 'wgsl', 'wiki', 'wikitext', 'wit', 'wl', 'wolfram', 'xml', 'xsl', 'yaml', 'yml', 'zenscript', 'zig', 'zsh', '文言'];

/**
 * A [marked](https://marked.js.org/) extension for integrating [Shiki](https://shiki.style/) syntax highlighting.
 */
export default function markedShiki(options: Options = {}): MarkedExtension {
    const { highlight, container } = options;

    return {
        async: true,
        async walkTokens(token) {
            if (token.type !== 'code' || typeof highlight !== 'function') return;

            let [lang, ...props] = (token as Tokens.Code).lang?.split(' ') ?? [];

            if (!lang) {
                lang = (flourite as unknown as ((snippet: string, options?: FluoriteOptions) => DetectedLanguage))(token.text, {
                    shiki: true,
                }).language;
            }

            if (lang === 'unknown' || !SUPPORTED_LANGS.includes(lang)) {
                lang = 'text';
            }

            const { text } = token;
            const highlightedText = await highlight(text, lang, props);
            const htmlText = !container
                ? highlightedText
                : container
                    .replace('%l', String(lang).toUpperCase())
                    .replace('%s', highlightedText)
                    .replace('%t', text);

            // transforms token to html
            Object.assign(token, {
                type: 'html',
                block: true,
                text: `${htmlText}\n`,
            });
        },
    };
}
