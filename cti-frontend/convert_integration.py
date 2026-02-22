import os
import re

SOURCE_DIR = r"c:\Users\ksml2\OneDrive\Documents\HERE\CTIAPPdrop\cti-frontend\src\_integration_source\components"
TARGET_DIR = r"c:\Users\ksml2\OneDrive\Documents\HERE\CTIAPPdrop\cti-frontend\src\components\new-asset"
UTILS_PATH = "../../lib/utils"

def ensure_dir(d):
    if not os.path.exists(d):
        os.makedirs(d)

def remove_types(content):
    # Remove interface/type definitions
    content = re.sub(r'interface\s+\w+\s*\{[^}]*\}', '', content, flags=re.MULTILINE|re.DOTALL)
    content = re.sub(r'type\s+\w+\s*=[^;]+;', '', content, flags=re.MULTILINE|re.DOTALL)
    
    # Remove type annotations in functions: (arg: Type) -> (arg)
    # Simple heuristic: remove ": Type" patterns
    # content = re.sub(r':\s*[A-Z]\w+(\[\])?', '', content) # Too risky for object literals
    
    # Remove generic parameters <T>
    content = re.sub(r'const\s+\w+\s*=\s*React\.forwardRef<[^>]+>', 'const Comp = React.forwardRef', content) # Specific fix for forwardRef
    
    # Simple regex for TS is hard, but we can try basic stripping
    # Remove "as Type"
    content = re.sub(r'\s+as\s+\w+', '', content)
    
    return content

def transform_imports(content, is_ui):
    # Fix @/components/ui imports
    if is_ui:
        # Inside ui/, imports to other ui items are usually relative or @/components/ui
        content = content.replace('@/components/ui', '.')
        content = content.replace('@/lib/utils', UTILS_PATH)
    else:
        # Inside new-asset/, imports to ui are ./ui
        content = content.replace('@/components/ui', './ui')
        content = content.replace('@/components', '.') # Sibling components
        content = content.replace('@/lib/utils', '../../lib/utils')

    # Remove duplicates or fix extensions? No, bundler handles exts.
    return content

def convert_file(subdir, filename):
    src_path = os.path.join(subdir, filename)
    rel_dir = os.path.relpath(subdir, SOURCE_DIR)
    
    is_ui = 'ui' in rel_dir.split(os.sep)
    
    dest_subdir = os.path.join(TARGET_DIR, rel_dir)
    ensure_dir(dest_subdir)
    
    dest_filename = filename.replace('.tsx', '.jsx').replace('.ts', '.js')
    dest_path = os.path.join(dest_subdir, dest_filename)
    
    with open(src_path, 'r', encoding='utf-8') as f:
        content = f.read()

    # Heavy regex to strip TS types typically found in shadcn
    # Remove "as const"
    content = re.sub(r'\s+as\s+const', '', content)

    # Remove generic type arguments in hooks: useState<string[]> -> useState
    # Match: <[a-zA-Z0-9\[\]\s|&]+> (basic nesting)
    # This is hard to do perfectly with regex, so we target common hook patterns
    content = re.sub(r'(useState|useRef|useContext|createContext)<[^>]+>', r'\1', content)

    # Remove interface definitions (multiline)
    content = re.sub(r'interface\s+\w+\s*\{[^}]*\}', '', content, flags=re.MULTILINE|re.DOTALL)
    
    # Remove type definitions (multiline)
    # Match: export type Foo = { ... }
    # We need to be careful about nested braces. Regex can't handle infinite nesting.
    # Approach: Remove `export type Name = ...` until the first `}` at the start of a line? Or assume typical formatting.
    # Better: Remove `export type .*? =` and let the object sit? No, that leaves the object.
    # Aggressive: remove blocks starting with type/interface until blank line?
    
    # Try removing typical object type definitions in one go
    content = re.sub(r'export\s+type\s+\w+\s*=\s*\{.*?\}(\s*&.*?)?', '', content, flags=re.MULTILINE|re.DOTALL)
    
    # If standard regex fails for nested types, we might leave some artifacts.
    # Manual cleanup or simple stripping of lines starting with 'export type' might work if formatted nicely.
    
    # Remove `type Name = ...` (non-export)
    content = re.sub(r'^type\s+\w+\s*=\s*.*?$', '', content, flags=re.MULTILINE)

    # Specific fix for chart.tsx complex type 
    if 'chart.tsx' in filename:
         content = re.sub(r'export type ChartConfig =[\s\S]*?^}', '', content, flags=re.MULTILINE)
         content = re.sub(r'type ChartContextProps =[\s\S]*?^}', '', content, flags=re.MULTILINE)
         content = re.sub(r' as React\.CSSProperties', '', content)
    
    # Remove casting `as ...` (simple cases)
    # content = re.sub(r'\s+as\s+[A-Z]\w+', '', content) 
    # Remove `as React.CSSProperties` etc
    content = re.sub(r'\s+as\s+React\.[a-zA-Z]+', '', content)

    
    # Remove "type " in imports: import { type Foo } -> import { Foo }
    # Also handle: import { a, type b } -> import { a, b }
    content = re.sub(r'import\s+\{([^}]+)\}', lambda m: f"import {{{m.group(1).replace('type ', '')}}}", content)

    # Remove function prop types: function Foo({ a, b }: Props)
    # Match: }:\s*... )
    # This is multline, tricky.
    # We try: look for } : [anything until )] )
    content = re.sub(r'\}(\s*:[^)]+)\s*\)', '})', content, flags=re.MULTILINE|re.DOTALL)
    
    # Remove imports of types (entire line) if it starts with import type
    content = re.sub(r'import\s+type\s+.*?;', '', content)
    
    transform_content = transform_imports(content, is_ui)
    
    with open(dest_path, 'w', encoding='utf-8') as f:
        f.write(transform_content)
    
    print(f"Converted {filename} to {dest_filename}")

def main():
    ensure_dir(TARGET_DIR)
    for root, dirs, files in os.walk(SOURCE_DIR):
        for file in files:
            if file.endswith('.tsx') or file.endswith('.ts'):
                convert_file(root, file)

if __name__ == '__main__':
    main()
