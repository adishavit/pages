set -u
line=$1; ref=$2; day=$3; root=$PWD; dir=$root/gps-$line-$day
mkdir -p "$dir/raw"; ln -sf "$root/raw/$day.jsonl.gz" "$dir/raw/"
export DATA="$dir" NODE_PATH="${NODE_PATH:-$root/node_modules}" APP="$root/app.html" MAXTRIPS=18 NODE_OPTIONS=--max-old-space-size=3000
node replay.cjs "$line" "$ref" "$day" > "$dir/log" 2>&1 && gzip -c "$dir/out/$line.jsonl" > "$dir/$line-$day.jsonl.gz"
