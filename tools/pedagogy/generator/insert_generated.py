# Assemble the narrative documents: head template + marker + generated tables, written to the output folder.
# The head templates (templates/*.md) hold the hand-written narrative part above each marker.
import paths

O = paths.out_dir()
W = paths.work_dir()
for doc, marker, src, headf in (('ANNUAL_PROGRESSION_2026_2027.md', '<!-- GENERATED:PROGRESSION -->', 'progression_tables.md', 'annual_head.md'),
                                ('LATE_START_CATCH_UP.md', '<!-- GENERATED:CATCHUP -->', 'catchup_tables.md', 'late_start_head.md')):
    head = open(f'{paths.TEMPLATES}/{headf}', encoding='utf-8').read()
    gen = open(f'{W}/{src}', encoding='utf-8').read()
    open(f'{O}/{doc}', 'w', encoding='utf-8').write(head + marker + '\n\n' + gen)
print('inserted')
