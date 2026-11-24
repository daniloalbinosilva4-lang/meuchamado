import re

with open("supabase/seeds/75_24_multi_church_seed.sql", "r", encoding="utf-8") as f:
    text = f.read()

# Lifes inserts
# ('44444444-7524-0003-0001-000000000001','11111111-7524-0001-0001-000000000001','Célula Esperança 1','22222222-7524-0002-0001-000000000006',...
lifes = re.findall(r"\('44444444-7524-0003-(\d{4})-(\d{12})',\s*'11111111-7524-0001-(\d{4})-\d{12}',\s*'([^']+)',\s*'22222222-7524-0002-(\d{4})-(\d{12})'", text)
print(f"Lifes matched: {len(lifes)}")
for l in lifes:
    life_church = l[0]
    life_num = l[1]
    church_id = l[2]
    life_name = l[3]
    leader_church = l[4]
    leader_num = l[5]
    match_church = (life_church == church_id == leader_church)
    print(f"Life {life_name} (ch={life_church}): Leader={leader_num} (ch={leader_church}) - Consistent: {match_church}")
