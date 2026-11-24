import re
from collections import Counter

def audit():
    with open("supabase/seeds/75_24_multi_church_seed.sql", "r", encoding="utf-8") as f:
        text = f.read()

    # Find people
    matches = re.findall(r"'22222222-7524-0002-(\d{4})-(\d{12})',\s*'(11111111-7524-0001-(\d{4})-\d{12})',\s*'([^']+)'", text)
    print(f"Total people found: {len(matches)}")
    counts = Counter(m[0] for m in matches)
    print(f"Counts per church: {dict(counts)}")
    
    # Check church match
    mismatches = [m for m in matches if m[0] != m[2]]
    print(f"Church ID mismatches: {len(mismatches)}")

    # Check sequence per church
    for c in ["0001", "0002", "0003", "0004"]:
        seqs = [int(m[1]) for m in matches if m[0] == c]
        print(f"Church {c}: {len(seqs)} people, min={min(seqs) if seqs else None}, max={max(seqs) if seqs else None}")
        dups = [item for item, count in Counter(seqs).items() if count > 1]
        if dups:
            print(f"  DUPLICATES in church {c}: {dups}")

    # Check lifes
    lifes = re.findall(r"'44444444-7524-0003-(\d{4})-(\d{12})',\s*'11111111-7524-0001-(\d{4})-\d{12}',\s*'([^']+)'", text)
    print(f"\nTotal lifes found: {len(lifes)}")
    lifes_counts = Counter(l[0] for l in lifes)
    print(f"Lifes per church: {dict(lifes_counts)}")

    # Check church memberships
    memberships = re.findall(r"'33333333-7524-0003-(\d{4})-(\d{12})',\s*'11111111-7524-0001-(\d{4})-\d{12}'", text)
    print(f"\nTotal memberships found: {len(memberships)}")
    mem_counts = Counter(m[0] for m in memberships)
    print(f"Memberships per church: {dict(mem_counts)}")

if __name__ == "__main__":
    audit()
