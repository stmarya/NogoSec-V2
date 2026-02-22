
import os

base_dir = r"c:\Users\ksml2\OneDrive\Documents\HERE\CTIAPPdrop - Copy (9)\backend\app\routes"
part1 = os.path.join(base_dir, "asset_routes_part1.tmp")
part2 = os.path.join(base_dir, "asset_routes_part2.tmp")
dest = os.path.join(base_dir, "asset_routes.py")

try:
    with open(dest, "wb") as outfile:
        if os.path.exists(part1):
            with open(part1, "rb") as infile:
                outfile.write(infile.read())
            print(f"Wrote part1 to {dest}")
        else:
            print("Part 1 missing!")
            
        if os.path.exists(part2):
            with open(part2, "rb") as infile:
                outfile.write(infile.read())
            print(f"Wrote part2 to {dest}")
        else:
            print("Part 2 missing!")
            
    # Clean up
    # if os.path.exists(part1): os.remove(part1)
    # if os.path.exists(part2): os.remove(part2)
    print("Done")
except Exception as e:
    print(e)
