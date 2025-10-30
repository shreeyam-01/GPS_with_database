import os
from flask import Flask, request, jsonify
from flask_cors import CORS
from supabase import create_client, Client
from dotenv import load_dotenv
import time

load_dotenv()

app = Flask(__name__)
CORS(app)

url: str = os.environ.get("SUPABASE_URL")
key: str = os.environ.get("SUPABASE_SERVICE_KEY")
supabase: Client = create_client(url, key)

# ----------------------------------

@app.route('/gps', methods=['POST'])
def receive_gps():
    data = request.get_json()
    print("Received:", data)
    
    try:
        bus_id_str = data.get('busID')
        lat = data.get('latitude')
        lon = data.get('longitude')
        timestamp = data.get('timestamp')

        vehicle_response = supabase.table('vehicle').select('vehicleid').eq('busnumber', bus_id_str).execute()
        
        if not vehicle_response.data:
            print(f"[Error] No vehicle found with BusNumber: {bus_id_str}")
            return jsonify({"status": "error", "message": "Vehicle not found"}), 404

        vehicle_id = vehicle_response.data[0]['vehicleid']

        log_data = {
            'vehicleid': vehicle_id,
            'latitude': lat,
            'longitude': lon,
            'timestamp': timestamp
        }
        
        insert_response = supabase.table('locationlog').insert(log_data).execute()
        
        return jsonify({"status": "success"}), 200

    except Exception as e:
        print(f"[Error] Failed to insert data: {e}")
        return jsonify({"status": "error", "message": str(e)}), 500

@app.route('/locations', methods=['GET'])
def get_locations():
    try:
        locations_response = supabase.table('currentbuslocation').select(
            'latitude, longitude, lastupdatetimestamp, vehicle(busnumber)'
        ).execute()
        
        return jsonify(locations_response.data)
        
    except Exception as e:
        print(f"[Error] Failed to fetch locations: {e}")
        return jsonify({"status": "error", "message": str(e)}), 500

if __name__ == '__main__':
    app.run(debug=True)